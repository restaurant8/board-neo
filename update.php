<?php
/**
 * 独立部署更新器。运行要求 PHP 8.1+、cURL、ZipArchive、站点目录支持同盘原子重命名。
 * 优先设置 BN_UPDATE_TOKEN 环境变量。也可将 SHA-256 摘要填入下方常量。
 * 使用 HTTPS 请求头 X-Update-Token。检查用 GET，执行用 POST + JSON version。
 */
const UPDATE_TOKEN_SHA256 = '';
const COMMITS_API = 'https://api.github.com/repos/restaurant8/board-neo/commits/dist-standalone';
const ARCHIVE_BASE = 'https://github.com/restaurant8/board-neo/archive/';

function require_update_request(array $server, string $action): void
{
    $token = $server['HTTP_X_UPDATE_TOKEN'] ?? '';
    $secret = getenv('BN_UPDATE_TOKEN');
    $valid = is_string($token) && $token !== '' && (
        $secret !== false && $secret !== ''
            ? hash_equals($secret, $token)
            : UPDATE_TOKEN_SHA256 !== '' && hash_equals(UPDATE_TOKEN_SHA256, hash('sha256', $token))
    );
    if (!$valid) {
        throw new RuntimeException('未授权，请检查更新密钥及服务器配置。', 403);
    }
    $method = ['check' => 'GET', 'apply' => 'POST'][$action] ?? null;
    if ($method === null || ($server['REQUEST_METHOD'] ?? '') !== $method) {
        throw new RuntimeException('不支持的更新操作或请求方式。', 405);
    }
}

function http_fetch(string $url): string
{
    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_FOLLOWLOCATION => true,
        CURLOPT_PROTOCOLS => CURLPROTO_HTTPS,
        CURLOPT_REDIR_PROTOCOLS => CURLPROTO_HTTPS,
        CURLOPT_TIMEOUT => 180,
        CURLOPT_CONNECTTIMEOUT => 10,
        CURLOPT_MAXREDIRS => 4,
        CURLOPT_SSL_VERIFYPEER => true,
        CURLOPT_USERAGENT => 'board-neo-updater',
        CURLOPT_HTTPHEADER => ['Accept: application/vnd.github+json'],
    ]);
    $body = curl_exec($ch);
    $code = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    if ($code !== 200 || !is_string($body) || $body === '') {
        throw new RuntimeException('获取 GitHub 更新信息或更新包失败。', 502);
    }
    return $body;
}

function is_commit(mixed $sha): bool
{
    return is_string($sha) && preg_match('/\A[0-9a-f]{40}\z/', $sha) === 1;
}

function current_version(string $root): string
{
    $index = file_get_contents("$root/index.html");
    if ($index === false) {
        throw new RuntimeException('无法读取当前入口。');
    }
    if (preg_match('/<!-- board-neo-version:([0-9a-f]{40}) -->\s*\z/', $index, $match)) {
        return $match[1];
    }
    // 兼容旧站点的七位短版本号。新版本和入口采用同一文件，一次切换。
    return is_file("$root/.bn-version") ? trim((string) file_get_contents("$root/.bn-version")) : '';
}

function write_checked(string $file, string $contents): void
{
    if (file_put_contents($file, $contents) !== strlen($contents) ||
        !hash_equals(hash('sha256', $contents), (string) hash_file('sha256', $file))) {
        throw new RuntimeException('写入或校验失败，请检查剩余空间与权限。');
    }
}

function cleanup_stage(string $stage): void
{
    foreach (new FilesystemIterator($stage) as $item) {
        if ($item->isDir() && !$item->isLink()) {
            cleanup_stage($item->getPathname());
        } else {
            @unlink($item->getPathname());
        }
    }
    @rmdir($stage);
}

function stage_release(ZipArchive $zip, string $stage, string $sha): array
{
    $prefix = "board-neo-$sha/";
    $checksums = json_decode((string) $zip->getFromName($prefix . 'release-sha256.json'), true);
    if (!is_array($checksums) || !isset($checksums['index.html'])) {
        throw new RuntimeException('版本目录或文件清单无效。');
    }

    // 仅读取清单声明的静态文件。配置、更新器和未声明的文件始终不参与切换。
    foreach ($checksums as $path => $hash) {
        if (!is_string($path) || !is_string($hash) ||
            ($path !== 'index.html' && !preg_match('~\A(?:assets/(?:[\w-]+/)*[\w-][\w.-]*\.(?:js|css|svg|png|webp|jpg|woff2?|ttf|gif|ico|wasm)|images/(?:[\w-]+/)*[\w-][\w.-]*\.(?:svg|png|webp|jpe?g|gif|ico))\z~', $path))) {
            throw new RuntimeException('静态资源路径无效。');
        }
        $blob = $zip->getFromName($prefix . $path);
        if ($blob === false || $blob === '' || !hash_equals($hash, hash('sha256', $blob))) {
            throw new RuntimeException('资源不完整或校验失败。');
        }
        $parent = dirname("$stage/$path");
        if (!is_dir($parent) && !mkdir($parent, 0700, true)) {
            throw new RuntimeException('无法创建暂存资源目录。');
        }
        write_checked("$stage/$path", $blob);
        if (!chmod("$stage/$path", 0644)) {
            throw new RuntimeException('无法设置资源权限。');
        }
    }

    $index = file_get_contents("$stage/index.html");
    if (!$index || !preg_match('~<script\b[^>]+src="/assets/[^"]+\.js"~i', $index)) {
        throw new RuntimeException('入口脚本缺失。');
    }
    preg_match_all('~(?:src|href)="/((?:assets|images)/[^"]+)"~i', $index, $matches);
    foreach ($matches[1] as $path) {
        if (!isset($checksums[$path])) {
            throw new RuntimeException('入口引用了缺失资源。');
        }
    }
    write_checked("$stage/index.html", $index . "\n<!-- board-neo-version:$sha -->\n");
    unset($checksums['index.html']);
    return $checksums;
}

function publish_release(string $root, string $sha, string $archive): void
{
    if (!is_commit($sha)) {
        throw new RuntimeException('更新版本无效。', 400);
    }
    $stage = "$root/.bn-stage-" . bin2hex(random_bytes(12));
    if (!mkdir($stage, 0700)) {
        throw new RuntimeException('无法创建更新暂存目录。');
    }
    try {
        foreach (['assets', 'images'] as $dir) {
            if (!mkdir("$stage/$dir", 0700) || is_link("$root/$dir") ||
                (!is_dir("$root/$dir") && !mkdir("$root/$dir", 0755))) {
                throw new RuntimeException('资源目录不可用。');
            }
        }
        write_checked("$stage/archive.zip", $archive);
        $zip = new ZipArchive();
        if ($zip->open("$stage/archive.zip") !== true) {
            throw new RuntimeException('更新包无法打开。');
        }
        try {
            $files = stage_release($zip, $stage, $sha);
        } finally {
            $zip->close();
        }
        // 先确认所有目标路径和冲突，再发布。带哈希的分块绝不覆盖。
        $changes = [];
        foreach ($files as $path => $hash) {
            $parent = $root;
            foreach (explode('/', dirname($path)) as $part) {
                $parent .= '/' . $part;
                if (is_link($parent) || (file_exists($parent) && !is_dir($parent))) {
                    throw new RuntimeException('资源目录不可用。');
                }
            }
            $dest = "$root/$path";
            if (is_link($dest) || (file_exists($dest) && !is_file($dest))) {
                throw new RuntimeException('资源目标不可用。');
            }
            $backup = null;
            if (is_file($dest)) {
                if (hash_equals($hash, (string) hash_file('sha256', $dest))) {
                    continue;
                }
                if (!str_starts_with($path, 'images/')) {
                    throw new RuntimeException('已有同名资源内容不同，需人工核对后更新。');
                }
                $backup = "$stage/backup-" . count($changes);
                if (!copy($dest, $backup)) {
                    throw new RuntimeException('无法备份旧图片。');
                }
            }
            $changes[$path] = $backup;
        }
        $previous = file_get_contents("$root/index.html");
        if (!$previous || !is_file("$root/settings.js") || is_link("$root/index.html")) {
            throw new RuntimeException('现有入口或运行配置缺失。');
        }
        write_checked("$stage/previous.html", $previous);
        $published = [];
        try {
            foreach ($changes as $path => $backup) {
                $dest = "$root/$path";
                if ((!is_dir(dirname($dest)) && !mkdir(dirname($dest), 0755, true)) ||
                    !rename("$stage/$path", $dest)) {
                    throw new RuntimeException('资源发布失败，未切换入口。');
                }
                $published[$dest] = $backup;
            }
            if (!rename("$stage/previous.html", "$root/.bn-previous.html") ||
                !rename("$stage/index.html", "$root/index.html")) {
                throw new RuntimeException('入口切换失败。');
            }
        } catch (Throwable $error) {
            foreach (array_reverse($published, true) as $dest => $backup) {
                if ($backup === null) {
                    unlink($dest);
                } else {
                    rename($backup, $dest);
                }
            }
            throw $error;
        }
    } finally {
        cleanup_stage($stage);
    }
}

function run_update(string $root, string $action, mixed $expected, callable $fetch): array
{
    $lock = null;
    if ($action === 'apply') {
        if (!is_commit($expected)) {
            throw new RuntimeException('请先检查更新。', 400);
        }
        $lock = fopen("$root/.bn-update.lock", 'c');
        if (!$lock || !flock($lock, LOCK_EX | LOCK_NB)) {
            throw new RuntimeException('无法取得更新锁，请稍后重试。', 409);
        }
    }
    try {
        $latest = json_decode($fetch(COMMITS_API), true);
        $sha = $latest['sha'] ?? null;
        if (!is_commit($sha)) {
            throw new RuntimeException('更新来源版本无效。', 502);
        }
        $current = current_version($root);
        if ($action === 'check') {
            return [
                'current_version' => $current ?: '未知',
                'latest_version' => $sha,
                'has_update' => $sha !== $current,
                'published_at' => $latest['commit']['committer']['date'] ?? '',
                'message' => $latest['commit']['message'] ?? '',
            ];
        }
        if ($action !== 'apply' || $expected !== $sha) {
            throw new RuntimeException('待更新版本已变化，请重新检查。', 409);
        }
        if ($current !== $sha) {
            publish_release($root, $sha, $fetch(ARCHIVE_BASE . "$sha.zip"));
        }
        return ['success' => true, 'version' => $sha];
    } finally {
        if ($lock) {
            flock($lock, LOCK_UN);
            fclose($lock);
        }
    }
}

if (PHP_SAPI === 'cli' && realpath($_SERVER['SCRIPT_FILENAME']) !== __FILE__) {
    return;
}

ini_set('display_errors', '0');
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
try {
    $action = $_GET['action'] ?? '';
    require_update_request($_SERVER, is_string($action) ? $action : '');
    $body = json_decode((string) file_get_contents('php://input'), true);
    if ($action === 'apply' && !is_array($body)) {
        throw new RuntimeException('请提交有效的更新参数。', 400);
    }
    $result = run_update(__DIR__, $action, $body['version'] ?? null, 'http_fetch');
} catch (Throwable $e) {
    http_response_code(in_array($e->getCode(), [400, 403, 405, 409, 502], true) ? $e->getCode() : 500);
    $result = ['error' => $e instanceof RuntimeException ? $e->getMessage() : '更新失败，请确认 PHP 扩展、文件权限和剩余空间。'];
}
echo json_encode($result, JSON_UNESCAPED_UNICODE);

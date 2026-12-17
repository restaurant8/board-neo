<?php
// No real server requests. All fixture files and locks live in a fresh temporary directory.
require __DIR__ . '/../public/update.php';

function check(bool $condition, string $message): void
{
    if (!$condition) {
        throw new LogicException($message);
    }
}

function fails(callable $test, int $code): void
{
    try {
        $test();
    } catch (RuntimeException $error) {
        check($error->getCode() === $code, 'unexpected failure: ' . $error->getMessage());
        return;
    }
    throw new LogicException('Expected failure was not raised');
}

function make_package(string $sha, array $files, array $replace = []): string
{
    $temp = tempnam(sys_get_temp_dir(), 'bn-zip');
    try {
        $zip = new ZipArchive();
        check($zip->open($temp, ZipArchive::OVERWRITE) === true, 'create zip');
        $prefix = "board-neo-$sha/";
        $hashes = [];
        foreach ($files as $path => $data) {
            $hashes[$path] = hash('sha256', $data);
            $zip->addFromString($prefix . $path, $replace[$path] ?? $data);
        }
        $zip->addFromString($prefix . 'release-sha256.json', json_encode($hashes));
        $zip->addFromString($prefix . 'settings.js', 'do not copy');
        $zip->addFromString($prefix . 'update.php', 'do not copy');
        check($zip->close(), 'finish zip');
        return file_get_contents($temp);
    } finally {
        unlink($temp);
    }
}

$server = ['REQUEST_METHOD' => 'POST', 'HTTP_X_UPDATE_TOKEN' => 'sample-secret'];
putenv('BN_UPDATE_TOKEN');
fails(fn() => require_update_request($server, 'apply'), 403);
putenv('BN_UPDATE_TOKEN=sample-secret');
fails(fn() => require_update_request(['REQUEST_METHOD' => 'GET', 'token' => 'sample-secret'], 'check'), 403);
fails(fn() => require_update_request(['HTTP_X_UPDATE_TOKEN' => 'bad'] + $server, 'apply'), 403);
fails(fn() => require_update_request(['REQUEST_METHOD' => 'GET'] + $server, 'apply'), 405);
require_update_request($server, 'apply');
require_update_request(['REQUEST_METHOD' => 'GET'] + $server, 'check');

$dir = sys_get_temp_dir() . '/bn-check-' . bin2hex(random_bytes(8));
mkdir($dir, 0700);
try {
    mkdir("$dir/assets");
    file_put_contents("$dir/assets/old.js", 'old chunk');
    file_put_contents("$dir/index.html", 'old index');
    file_put_contents("$dir/.bn-version", '1234567');
    file_put_contents("$dir/settings.js", 'local');
    file_put_contents("$dir/update.php", 'local');
    $sha = str_repeat('a', 40);
    $other = str_repeat('b', 40);
    $files = [
        'index.html' => '<script type="module" src="/assets/app.js"></script>',
        'assets/app.js' => 'new entry',
        'assets/lazy.js' => 'lazy chunk',
    ];
    $package = make_package($sha, $files);
    $requests = [];
    $fetch = function (string $url) use (&$requests, $sha, $package) {
        $requests[] = $url;
        if ($url === COMMITS_API) return json_encode(['sha' => $sha]);
        check($url === ARCHIVE_BASE . "$sha.zip", 'download must pin commit');
        return $package;
    };
    $result = run_update($dir, 'check', null, $fetch);
    check($result['has_update'] && $result['latest_version'] === $sha, 'check release');
    fails(fn() => run_update($dir, 'apply', null, $fetch), 400);
    fails(fn() => run_update($dir, 'apply', $other, $fetch), 409);
    fails(fn() => run_update($dir, 'apply', $sha, fn() => '{}'), 502);
    check($requests === [COMMITS_API, COMMITS_API], 'moved branch must not download');
    $lock = fopen("$dir/.bn-update.lock", 'c');
    flock($lock, LOCK_EX);
    fails(fn() => run_update($dir, 'apply', $sha, $fetch), 409);
    fclose($lock);

    fails(fn() => publish_release($dir, $other, $package), 0);
    fails(fn() => publish_release($dir, $sha, make_package($sha, array_slice($files, 0, 1, true))), 0);
    fails(fn() => publish_release($dir, $sha, make_package($sha, $files, ['assets/lazy.js' => 'damaged'])), 0);
    fails(fn() => publish_release($dir, $sha, make_package($sha, $files + ['assets/../extra.js' => 'bad'])), 0);
    // 模拟部分资源已经放入、后续资源同名冲突。不能改动入口、版本或旧分块。
    fails(fn() => publish_release($dir, $sha, make_package($sha, $files + ['assets/old.js' => 'different'])), 0);
    check(current_version($dir) === '1234567' && file_get_contents("$dir/index.html") === 'old index', 'old entry');
    check(file_get_contents("$dir/assets/old.js") === 'old chunk', 'old chunk');
    check(!glob("$dir/.bn-stage-*"), 'cleanup failed release');
    check(!file_exists("$dir/assets/app.js") && !file_exists("$dir/assets/lazy.js"), 'partial publication');
    $result = run_update($dir, 'apply', $sha, $fetch);
    check($result['success'] && current_version($dir) === $sha, 'atomic switch');
    check(file_get_contents("$dir/.bn-previous.html") === 'old index', 'backup');
    check(file_get_contents("$dir/assets/old.js") === 'old chunk', 'preserve old assets');
    check(file_get_contents("$dir/assets/lazy.js") === 'lazy chunk', 'publish lazy assets');
    check(file_get_contents("$dir/settings.js") === 'local' && file_get_contents("$dir/update.php") === 'local', 'config');
    check(!run_update($dir, 'check', null, $fetch)['has_update'], 'no update');
    run_update($dir, 'apply', $sha, $fetch);
    check(count(array_filter($requests, fn($url) => $url !== COMMITS_API)) === 1, 'idempotent apply');
    file_put_contents("$dir/images/icon.png", 'old');
    $icons = $files + ['images/icon.png' => 'new', 'images/dark/logo.png' => 'nested'];
    fails(fn() => publish_release($dir, $other, make_package($other, $icons + ['images/../escape.png' => 'bad'])), 0);
    check(file_get_contents("$dir/images/icon.png") === 'old', 'failed preflight must retain images');
    // Make the last rename fail after the image and new assets were installed.
    unlink("$dir/.bn-previous.html");
    mkdir("$dir/.bn-previous.html");
    set_error_handler(static fn ($level, $message) => str_contains($message, '.bn-previous.html'));
    try {
        fails(fn() => publish_release($dir, $other, make_package($other, $icons + ['assets/added.js' => 'added'])), 0);
    } finally {
        restore_error_handler();
        rmdir("$dir/.bn-previous.html");
    }
    check(current_version($dir) === $sha, 'rollback keeps the active release');
    check(file_get_contents("$dir/images/icon.png") === 'old', 'rollback restores overwritten images');
    check(!file_exists("$dir/assets/added.js") && !file_exists("$dir/images/dark/logo.png"), 'rollback removes new files');
    publish_release($dir, $other, make_package($other, $icons));
    check(file_get_contents("$dir/images/icon.png") === 'new', 'replace image');
    check(file_get_contents("$dir/images/dark/logo.png") === 'nested', 'nested image');
    if (isset($argv[1])) {
        // 可选验证真实构建目录，仍使用本地 ZIP 和模拟提交。
        $dist = $argv[1];
        $release = [];
        foreach (json_decode(file_get_contents("$dist/release-sha256.json"), true) as $path => $hash) {
            $release[$path] = file_get_contents("$dist/$path");
            check(hash('sha256', $release[$path]) === $hash, "checksum $path");
        }
        publish_release($dir, $other, make_package($other, $release));
        check(current_version($dir) === $other, 'built release');
        echo count($release) . " build files verified\n";
    }
    echo "Standalone updater tests passed\n";
} finally {
    cleanup_stage($dir);
}

import { Activity } from 'lucide-react'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  type RangeMode,
  type useTimeRange,
  RANGE_OPTIONS,
} from './use-time-range'

type Props = ReturnType<typeof useTimeRange>

/** 官方同款全局时间范围下拉（今天 / 最近7天 / 最近15天 / 最近30天 / 自定义范围）。 */
export function TimeRangeSelect({
  mode,
  setMode,
  customStart,
  setCustomStart,
  customEnd,
  setCustomEnd,
}: Props) {
  return (
    <div className='flex flex-wrap items-center gap-2'>
      {mode === 'custom' && (
        <>
          <Input
            type='date'
            className='h-8 w-36'
            value={customStart}
            max={customEnd}
            onChange={(e) => setCustomStart(e.target.value)}
          />
          <span className='text-sm text-muted-foreground'>~</span>
          <Input
            type='date'
            className='h-8 w-36'
            value={customEnd}
            onChange={(e) => setCustomEnd(e.target.value)}
          />
        </>
      )}
      <Select value={mode} onValueChange={(v) => setMode(v as RangeMode)}>
        <SelectTrigger className='h-8 w-32'>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {RANGE_OPTIONS.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Activity className='size-5 text-muted-foreground' />
    </div>
  )
}

import { Check, Palette } from 'lucide-react'

const palette = {
  Indigo: '#5346c9',
  Blue: '#2563cb',
  Teal: '#0d807c',
  Green: '#20834d',
  Amber: '#b66015',
  Rose: '#c53f62',
  Purple: '#8542c4',
  Slate: '#53617a',
}

export function AvatarColor({
  value,
  onChange,
  disabled,
}: {
  value: string | null
  onChange: (color: string | null) => void
  disabled?: boolean
}) {
  return (
    <fieldset className="avatar-colors" disabled={disabled}>
      <legend>Avatar color</legend>
      <div>
        <button
          type="button"
          aria-label="Automatic color"
          title="Automatic color"
          aria-pressed={value === null}
          onClick={() => onChange(null)}
        >
          <Palette size={16} />
        </button>
        {Object.entries(palette).map(([label, color]) => (
          <button
            key={color}
            type="button"
            title={label}
            aria-label={label}
            aria-pressed={value === color}
            style={{ backgroundColor: color }}
            onClick={() => onChange(color)}
          >
            {value === color && <Check size={16} />}
          </button>
        ))}
      </div>
    </fieldset>
  )
}

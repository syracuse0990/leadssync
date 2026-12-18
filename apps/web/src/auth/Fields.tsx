import { useId, useState } from 'react'
import { Building2, Eye, EyeOff, UsersRound, UserRound } from 'lucide-react'

interface PasswordProps {
  name: 'password' | 'confirm'
  label: string
  onForgot?: () => void
}

export function PasswordField({ name, label, onForgot }: PasswordProps) {
  const id = useId()
  const [visible, setVisible] = useState(false)
  const hint = !onForgot && name === 'password'
  const Action = visible ? EyeOff : Eye
  return (
    <div className="auth-field">
      <div className="auth-label">
        <label htmlFor={id}>{label}</label>
        {onForgot && (
          <button type="button" className="auth-link" onClick={onForgot}>
            Forgot password?
          </button>
        )}
      </div>
      <div className="auth-password">
        <input
          id={id}
          name={name}
          autoComplete={onForgot ? 'current-password' : 'new-password'}
          type={visible ? 'text' : 'password'}
          required
          minLength={onForgot ? 1 : 10}
          maxLength={128}
          spellCheck={false}
          autoCapitalize="none"
          placeholder={name === 'confirm' ? 'Repeat your password' : 'Enter your password'}
          aria-describedby={hint ? id + '-hint' : undefined}
        />
        <button
          type="button"
          aria-label={(visible ? 'Hide ' : 'Show ') + (name === 'confirm' ? 'confirmation' : 'password')}
          onClick={() => setVisible(!visible)}
        >
          <Action size={18} />
        </button>
      </div>
      {hint && <small id={id + '-hint'}>Use at least 10 characters.</small>}
    </div>
  )
}

const kinds = {
  individual: { icon: UserRound, name: 'Individual', placeholder: 'Personal projects' },
  group: { icon: UsersRound, name: 'Group', placeholder: 'Design team' },
  company: { icon: Building2, name: 'Company', placeholder: 'Acme Studio' },
}

export function WorkspaceFields({ active }: { active: boolean }) {
  const [selected, setSelected] = useState<keyof typeof kinds>('individual')
  return (
    <fieldset disabled={!active} hidden={!active}>
      <div className="auth-fields">
        <fieldset>
          <legend>Workspace type</legend>
          <div className="auth-kinds">
            {(Object.keys(kinds) as (keyof typeof kinds)[]).map((kind) => {
              const { icon: Icon, name } = kinds[kind]
              return (
                <label key={kind}>
                  <input
                    type="radio"
                    name="kind"
                    checked={selected === kind}
                    value={kind}
                    onChange={() => setSelected(kind)}
                  />
                  <Icon size={22} />
                  {name}
                </label>
              )
            })}
          </div>
        </fieldset>
        <label className="auth-field">
          Workspace name
          <input
            name="workspaceName"
            required
            maxLength={80}
            autoComplete={selected === 'company' ? 'organization' : 'off'}
            pattern=".*\S.*"
            title="Enter a workspace name."
            placeholder={kinds[selected].placeholder}
          />
        </label>
      </div>
    </fieldset>
  )
}

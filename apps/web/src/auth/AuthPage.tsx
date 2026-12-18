import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CircleAlert,
  CircleCheck,
  CircleDashed,
  Globe,
  Hourglass,
  LoaderCircle,
  MailCheck,
} from 'lucide-react'
import { ApiError, request } from '../api'
import { PasswordField, WorkspaceFields } from './Fields'
import './auth.css'

export type AuthRoute = 'login' | 'signup' | 'forgot' | 'reset' | 'verify' | 'invite' | 'setup'

export interface AuthPageProps {
  page: AuthRoute
  token?: string
  onSuccess: () => Promise<void>
  navigate: (page: 'home' | 'login' | 'signup' | 'forgot' | 'app') => void
}

const content = {
  login: {
    title: 'Welcome back',
    description: 'Sign in to your LeadsSync account.',
    action: 'Sign in',
  },
  signup: {
    title: 'Create your account',
    description: 'You’ll set up your workspace in the next step.',
    action: 'Continue',
  },
  workspace: {
    title: 'Set up your workspace',
    description: 'You’ll be the account holder. You can invite people later.',
    action: 'Create account',
  },
  forgot: {
    title: 'Forgot your password?',
    description: 'Enter your account email to request a password reset link.',
    action: 'Send reset link',
  },
  invite: {
    title: 'Join your team',
    description: 'Create a member account to accept your workspace invitation.',
    action: 'Join workspace',
  },
  setup: {
    title: 'Set up Super Admin',
    description: 'Create the account that manages LeadsSync workspaces.',
    action: 'Create Super Admin',
  },
  reset: {
    title: 'Set a new password',
    description: 'Changing your password signs you out on all devices.',
    action: 'Reset password',
  },
  verify: {
    title: 'Verify your email',
    description: 'Confirm this email address belongs to your LeadsSync account.',
    action: 'Verify email',
  },
}

type Result = { title: string; description: string; destination: 'app' | 'login' }

function AuthForm({ page, token, onSuccess, navigate }: AuthPageProps) {
  const [workspaceStep, setWorkspaceStep] = useState(false)
  const [result, setResult] = useState<Result>()
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const titleRef = useRef<HTMLHeadingElement>(null)
  const copy = content[workspaceStep ? 'workspace' : page]
  const creating = page === 'signup' || page === 'invite' || page === 'setup'
  const needsToken = ['invite', 'reset', 'verify', 'setup'].includes(page)
  const invalidLink = needsToken && !/^[a-f0-9]{64}$/.test(token ?? '')
  const title = result?.title ?? (invalidLink ? 'Incomplete link' : copy.title)

  useEffect(() => {
    document.title = title + ' · LeadsSync'
    titleRef.current?.focus({ preventScroll: true })
    titleRef.current?.closest('.auth-page')?.scrollTo(0, 0)
  }, [title])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting || invalidLink) return
    const form = new FormData(event.currentTarget)
    const name = String(form.get('name') ?? '').trim()
    const email = String(form.get('email') ?? '').trim()
    const password = String(form.get('password') ?? '')
    setError('')
    if (page === 'signup' && !workspaceStep) {
      setWorkspaceStep(true)
      return
    }
    if (form.has('confirm') && password !== form.get('confirm')) {
      setError('The passwords don’t match. Enter the same password in both fields.')
      return
    }
    setSubmitting(true)
    try {
      switch (page) {
        case 'forgot':
          await request('forgot-password', 'POST', { email })
          setResult({
            title: 'Check your inbox',
            description:
              'If this address matches an account, you’ll receive a reset link. The link expires in 30 minutes.',
            destination: 'login',
          })
          return
        case 'reset':
          await request('reset-password', 'POST', { token, password })
          setResult({
            title: 'Password updated',
            description: 'Use your new password the next time you sign in.',
            destination: 'login',
          })
          return
        case 'verify':
          await request('verify-email', 'POST', { token })
          setResult({
            title: 'Email verified',
            description: 'Your email address is confirmed.',
            destination: 'app',
          })
          return
        case 'login':
          await request('login', 'POST', { email, password })
          break
        case 'signup':
          await request('register', 'POST', {
            name,
            email,
            password,
            kind: form.get('kind'),
            workspaceName: String(form.get('workspaceName')).trim(),
          })
          break
        case 'invite': {
          const response = await request<{ pending: boolean } | null>('register', 'POST', {
            name,
            email,
            password,
            inviteToken: token,
          })
          if (response?.pending) {
            setResult({
              title: 'Awaiting approval',
              description:
                'Your request is with the Account Holder. Once they approve it, sign in with the email and password you just used.',
              destination: 'login',
            })
            return
          }
          break
        }
        case 'setup':
          await request('admin/setup', 'POST', { token, name, email, password })
          break
      }
      await onSuccess()
    } catch (reason) {
      if (reason instanceof ApiError) {
        if (page === 'signup' && /email|password/i.test(reason.message)) setWorkspaceStep(false)
        setError(reason.message)
      } else {
        setError('Couldn’t reach LeadsSync. Check your connection and try again.')
      }
    } finally {
      setSubmitting(false)
    }
  }

  const backToLogin = (
    <button className="auth-link" type="button" onClick={() => navigate('login')}>
      <ArrowLeft size={15} /> Back to sign in
    </button>
  )

  return (
    <div className="auth-content">
      {result && (
        <span className="auth-badge">
          {page === 'forgot' ? <MailCheck /> : page === 'invite' ? <Hourglass /> : <Check />}
        </span>
      )}
      {page === 'signup' && (
        <div className="auth-steps">
          <span>Step {workspaceStep ? '2' : '1'} of 2</span>
          <i />
          <i data-filled={workspaceStep} />
        </div>
      )}
      <h1 tabIndex={-1} ref={titleRef}>
        {title}
      </h1>
      {result ? (
        <>
          <p>{result.description}</p>
          <button className="auth-submit" type="button" onClick={() => navigate(result.destination)}>
            {result.destination === 'login' ? 'Back to sign in' : 'Continue to LeadsSync'}{' '}
            <ArrowRight size={17} />
          </button>
          {page === 'forgot' && (
            <div className="auth-footer">
              <button type="button" className="auth-link" onClick={() => setResult(undefined)}>
                Try a different address
              </button>
            </div>
          )}
        </>
      ) : invalidLink ? (
        <>
          <p>Open the complete link you received to continue.</p>
          <div className="auth-footer">
            {page === 'reset' ? (
              <button type="button" className="auth-link" onClick={() => navigate('forgot')}>
                Request a new link
              </button>
            ) : (
              backToLogin
            )}
          </div>
        </>
      ) : (
        <>
          <p>{copy.description}</p>
          <form method="post" onSubmit={submit} aria-busy={submitting}>
            <fieldset disabled={submitting}>
              {/* Keep the first step mounted so Back preserves input without storing credentials. */}
              {page !== 'verify' && (
                <div className="auth-fields" hidden={workspaceStep}>
                  {creating && (
                    <label className="auth-field">
                      Full name
                      <input
                        name="name"
                        autoComplete="name"
                        maxLength={80}
                        required
                        pattern=".*\S.*"
                        title="Enter your name."
                        placeholder="Your full name"
                      />
                    </label>
                  )}
                  {page !== 'reset' && (
                    <label className="auth-field">
                      Email
                      <input
                        type="email"
                        name="email"
                        required
                        maxLength={254}
                        autoCapitalize="none"
                        autoComplete={page === 'login' ? 'username' : 'email'}
                        pattern=".+@.+\..+"
                        title="Enter a complete email address."
                        spellCheck={false}
                        placeholder="you@example.com"
                      />
                    </label>
                  )}
                  {page !== 'forgot' && (
                    <PasswordField
                      name="password"
                      label={page === 'reset' ? 'New password' : 'Password'}
                      onForgot={page === 'login' ? () => navigate('forgot') : undefined}
                    />
                  )}
                  {(page === 'reset' || page === 'setup') && (
                    <PasswordField name="confirm" label="Confirm password" />
                  )}
                </div>
              )}
              {page === 'signup' && <WorkspaceFields active={workspaceStep} />}
              {error && (
                <div role="alert" className="auth-error">
                  <CircleAlert size={17} />
                  <span>{error}</span>
                </div>
              )}
              <button type="submit" className="auth-submit">
                {submitting ? (
                  <>
                    <LoaderCircle size={17} /> Please wait…
                  </>
                ) : (
                  <>
                    {copy.action} <ArrowRight size={17} />
                  </>
                )}
              </button>
              <div className="auth-footer">
                {page === 'login' && (
                  <>
                    New to LeadsSync?{' '}
                    <button className="auth-link" type="button" onClick={() => navigate('signup')}>
                      Create account
                    </button>
                  </>
                )}
                {page === 'signup' && !workspaceStep && (
                  <>
                    Already have an account?{' '}
                    <button className="auth-link" type="button" onClick={() => navigate('login')}>
                      Sign in
                    </button>
                  </>
                )}
                {workspaceStep && (
                  <button
                    type="button"
                    className="auth-link"
                    onClick={() => {
                      setError('')
                      setWorkspaceStep(false)
                    }}
                  >
                    <ArrowLeft size={15} /> Back to account details
                  </button>
                )}
                {page === 'reset' && error ? (
                  <button className="auth-link" type="button" onClick={() => navigate('forgot')}>
                    Request a new link
                  </button>
                ) : (
                  page !== 'login' && page !== 'signup' && backToLogin
                )}
              </div>
            </fieldset>
          </form>
        </>
      )}
    </div>
  )
}

export function AuthPage(props: AuthPageProps) {
  return (
    <main className="auth-page">
      <section className="auth-main">
        <header>
          <button
            type="button"
            className="auth-brand"
            onClick={() => props.navigate('home')}
            aria-label="LeadsSync home"
          >
            <img src="/logo.svg" alt="" width="32" height="32" />
            LeadsSync
          </button>
        </header>
        <AuthForm key={props.page + (props.token ?? '')} {...props} />
      </section>
      <div className="auth-art" aria-hidden="true">
        <div className="auth-scene">
          <div className="auth-project">
            <div className="auth-project-name">
              <span>
                <Globe size={21} />
              </span>
              Website Redesign
            </div>
            <div className="auth-checks">
              <div>
                <CircleCheck /> Site structure <img src="/people/4.webp" alt="" />
              </div>
              <div>
                <CircleCheck /> Navigation menu <img src="/people/2.webp" alt="" />
              </div>
              <div>
                <CircleDashed /> Homepage review <img src="/people/1.webp" alt="" />
              </div>
            </div>
          </div>
          <div className="auth-note">
            <img src="/people/1.webp" alt="" />
            <div>
              <strong>Mia Chen</strong>
              <p>The new homepage is ready for review!</p>
            </div>
          </div>
        </div>
      </div>
    </main>
  )
}

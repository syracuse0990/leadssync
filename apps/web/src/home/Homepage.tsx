import { useEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  ArrowUpRight,
  Blocks,
  Building2,
  CalendarCheck,
  Check,
  ChevronDown,
  CircleHelp,
  Columns3,
  LayoutDashboard,
  Menu,
  Minus,
  PenTool,
  Play,
  Plus,
  Route,
  Sparkles,
  UserRound,
  UsersRound,
  Video,
  X,
} from 'lucide-react'
import { RoadmapArt } from './RoadmapArt'
import { Preview } from './Preview'
import '@fontsource/instrument-serif/latin-400-italic.css'
import './home.css'

const roadmap = [
  {
    Icon: PenTool,
    title: 'Collaborative design',
    lead: 'Draw the interface beside the brief.',
    copy: 'Sketch screens on a shared canvas, leave comments and link the chosen design to its implementation task. Designers and developers will be able to work from the same revision.',
  },
  {
    Icon: Video,
    title: 'Online meetings',
    lead: 'Keep decisions with the project.',
    copy: 'Start a video call from a project, keep meeting notes alongside it, and turn action items into assigned tasks with deadlines.',
  },
  {
    Icon: CalendarCheck,
    title: 'Attendance calendars',
    lead: 'Plan around who’s available.',
    copy: 'See workdays, time off and attendance beside project milestones. A team lead could move a review to a day when the whole team is available.',
  },
  {
    Icon: Blocks,
    title: 'Connected apps',
    lead: 'Let a task reflect work outside the board.',
    copy: 'Planned opt-in connections for VS Code, Cursor and Excel will suggest progress updates from activity you choose to share. Review an update before it appears on the project.',
  },
  {
    Icon: Sparkles,
    title: 'AI assistance & workflows',
    lead: 'Turn a brief into a plan you can edit.',
    copy: 'Ask an AI assistant to break a goal into tasks, flag blockers and suggest the next handoff. Review proposed actions before a workflow runs.',
  },
  {
    Icon: Route,
    title: 'User journeys',
    lead: 'Follow the customer through each step.',
    copy: 'Map a journey from first visit to repeat use. Link each step to a design, an owner and the work needed to improve it.',
  },
]
const teams = [
  {
    Icon: UserRound,
    title: 'Individuals',
    label: 'Personal workspace',
    copy: 'Keep client work separate by project and start each morning with a single list of what’s due.',
    items: ['Draft the project brief', 'Review client feedback', 'Send final files'],
    names: ['Today', 'Tomorrow', 'Friday'],
  },
  {
    Icon: UsersRound,
    title: 'Groups',
    label: 'Design team',
    copy: 'Hand a task from the writer to the designer, collect feedback in one thread, and give the reviewer a clear deadline.',
    items: ['Write launch copy', 'Design the homepage', 'Review the prototype'],
    names: ['Mia', 'Leo', 'Alex'],
  },
  {
    Icon: Building2,
    title: 'Companies',
    label: 'Portfolio overview',
    copy: 'Give your company its own workspace. Invite members, manage access and track every project’s progress on a single dashboard.',
    items: ['Website redesign', 'Mobile app', 'Brand identity'],
    names: ['75%', '50%', '90%'],
  },
]
const faq = [
  [
    'What can I use today?',
    'Start a project, assign tasks, add checklists and discuss work with your team. Use the board, list, timeline or calendar to plan work and the dashboard to track progress. The features in the roadmap are still in development.',
  ],
  [
    'Can I explore LeadsSync before signing up?',
    'Yes. The interactive demo saves its example projects in this browser. When you create an account, you get a new, empty workspace.',
  ],
  [
    'Who can see the work in my account?',
    'Your account holder and invited users share access to all projects in that workspace. The platform’s Super Admin can manage accounts and access status. The admin console does not show your tasks or comments.',
  ],
  [
    'How do I invite my team?',
    'After verifying your email, open Team and choose Invite members. Create a single-use invitation link and share it privately. It expires after seven days. Each email address belongs to one workspace.',
  ],
  [
    'Does LeadsSync track activity on my computer?',
    'No. Today’s activity log records changes made inside LeadsSync. Connections to development tools and spreadsheets are planned as opt-in features.',
  ],
] as const

type Props = { navigate: (page: 'login' | 'signup' | 'demo') => void }
function Brand() {
  return (
    <span className="hp-brand">
      <img src="/logo.svg" width={34} height={34} alt="" />
      LeadsSync
    </span>
  )
}

export function Homepage({ navigate }: Props) {
  const [menu, setMenu] = useState<'Product' | 'Solutions'>()
  const [mobile, toggle] = useState(false)
  const [team, choose] = useState(1)
  const [selected, setSelected] = useState(0)
  const header = useRef<HTMLElement>(null)
  const root = useRef<HTMLDivElement>(null)
  const active = teams[team]
  const current = roadmap[selected]
  function hide() {
    setMenu(undefined)
    toggle(false)
  }
  function scroll(id: string) {
    hide()
    const target = document.getElementById(id)
    if (target && root.current)
      root.current.scrollTo({
        top: target.offsetTop - (id === 'product' ? 108 : 70),
        behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
      })
  }
  useEffect(() => {
    document.title = 'LeadsSync — Project management for you and your team'
    function away(e: Event) {
      if (!header.current?.contains(e.target as Node)) hide()
    }
    function escape(e: KeyboardEvent) {
      if (e.key === 'Escape') hide()
    }
    document.addEventListener('pointerdown', away)
    document.addEventListener('focusin', away)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', away)
      document.removeEventListener('focusin', away)
      document.removeEventListener('keydown', escape)
    }
  }, [])

  return (
    <div className="hp" ref={root}>
      <header className="hp-top" ref={header}>
        <div className="hp-top-inner">
          <button
            onClick={() => {
              hide()
              root.current?.scrollTo({ top: 0 })
            }}
            aria-label="LeadsSync home"
          >
            <Brand />
          </button>
          <nav aria-label="Website" className={mobile ? 'expanded' : ''}>
            {(['Product', 'Solutions'] as const).map((item) => (
              <div key={item}>
                <button
                  aria-expanded={menu === item}
                  onClick={() => setMenu(menu === item ? undefined : item)}
                >
                  {item}
                  <ChevronDown size={15} />
                </button>
                {menu === item && (
                  <div className="hp-drop">
                    {item === 'Solutions' ? (
                      teams.map(({ title, Icon }, i) => (
                        <button
                          key={title}
                          onClick={() => {
                            choose(i)
                            scroll('solutions')
                          }}
                        >
                          <Icon />
                          {title}
                        </button>
                      ))
                    ) : (
                      <>
                        <button onClick={() => scroll('product')}>
                          <Columns3 />
                          Project views
                        </button>
                        <button onClick={() => navigate('demo')}>
                          <LayoutDashboard />
                          Interactive demo
                          <ArrowUpRight />
                        </button>
                        <button
                          onClick={() => {
                            setSelected(3)
                            scroll('roadmap')
                          }}
                        >
                          <Blocks />
                          Planned integrations
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            ))}
            <button onClick={() => scroll('roadmap')}>Roadmap</button>
            <button onClick={() => scroll('faq')}>FAQ</button>
          </nav>
          <div className="hp-actions">
            <button className="hp-login" onClick={() => navigate('login')}>
              Log in
            </button>
            <button className="hp-btn hp-top-cta" onClick={() => navigate('signup')}>
              Get started <ArrowRight size={16} />
            </button>
            <button
              className="hp-hamburger"
              aria-label={mobile ? 'Close menu' : 'Open menu'}
              aria-expanded={mobile}
              onClick={() => toggle(!mobile)}
            >
              {mobile ? <X /> : <Menu />}
            </button>
          </div>
        </div>
      </header>
      <main>
        <section className="hp-hero">
          <div className="hp-sky" />
          <div className="hp-intro">
            <h1>
              All your work,
              <br />
              perfectly <em>in sync.</em>
            </h1>
            <p>
              Plan projects, assign tasks, and track progress in one shared workspace, from the first
              idea to the final handoff.
            </p>
            <div className="hp-ctas">
              <button className="hp-btn hp-cta" onClick={() => navigate('signup')}>
                Get started <ArrowRight size={19} />
              </button>
              <button className="hp-btn hp-explore" onClick={() => navigate('demo')}>
                <Play size={16} fill="currentColor" />
                Explore demo
              </button>
            </div>
          </div>
          <Preview open={() => navigate('demo')} />
        </section>
        <section id="solutions" className="hp-section hp-solutions">
          <div>
            <span className="hp-kicker">Who it’s for</span>
            <h2>
              A workspace that
              <br />
              fits <em>your team.</em>
            </h2>
            <div className="hp-types">
              {teams.map(({ Icon, title }, i) => (
                <button key={title} aria-pressed={team === i} onClick={() => choose(i)}>
                  <Icon size={17} />
                  {title}
                </button>
              ))}
            </div>
            <p>{active.copy}</p>
            <button className="hp-text" onClick={() => navigate('signup')}>
              Create your workspace <ArrowRight size={18} />
            </button>
          </div>
          <div className="hp-example">
            <div className="hp-checks">
              <strong>
                <img src="/logo.svg" alt="" width={22} />
                {active.label}
              </strong>
              {active.items.map((label, i) => (
                <div key={label}>
                  <i>{i === 0 && <Check size={14} />}</i>
                  {label}
                  <span>
                    {team === 1 && <img src={'/people/' + [1, 4, 0][i] + '.webp'} alt="" />}
                    {active.names[i]}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </section>
        <section className="hp-road" id="roadmap">
          <div className="hp-section">
            <div>
              <span className="hp-kicker">Product roadmap</span>
              <h2>
                What’s <em>next.</em>
              </h2>
              <p className="hp-vision">
                We’re building a way to follow one task from a design sketch to a meeting decision,
                through development and into a customer’s hands.
              </p>
              <div className="hp-road-list">
                {roadmap.map(({ title, Icon }, i) => (
                  <button key={title} aria-pressed={selected === i} onClick={() => setSelected(i)}>
                    <Icon size={20} />
                    {title}
                    <ArrowRight size={18} />
                  </button>
                ))}
              </div>
            </div>
            <div className="hp-planned" aria-live="polite">
              <RoadmapArt index={selected} />
              <span>Planned</span>
              <h3>{current.lead}</h3>
              <p>{current.copy}</p>
            </div>
          </div>
        </section>
        <section id="faq" className="hp-section hp-faq">
          <div>
            <span className="hp-kicker">
              <CircleHelp size={16} />
              FAQ
            </span>
            <h2>
              Good to <em>know.</em>
            </h2>
          </div>
          <div>
            {faq.map(([q, a]) => (
              <details key={q}>
                <summary>
                  {q}
                  <Plus size={20} />
                  <Minus size={20} />
                </summary>
                <p>{a}</p>
              </details>
            ))}
          </div>
        </section>
        <section className="hp-end">
          <h2>
            Start your <em>first project.</em>
          </h2>
          <button className="hp-btn hp-cta" onClick={() => navigate('signup')}>
            Get started <ArrowRight size={18} />
          </button>
        </section>
      </main>
      <footer className="hp-foot">
        <Brand />
        <span>© {new Date().getFullYear()} LeadsSync</span>
        <div className="spacer" />
        <button onClick={() => scroll('product')}>Product</button>
        <button onClick={() => scroll('roadmap')}>Roadmap</button>
        <button onClick={() => scroll('faq')}>FAQ</button>
      </footer>
    </div>
  )
}

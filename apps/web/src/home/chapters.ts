import { Blocks, CalendarCheck, PenTool, Route, Sparkles, Video } from 'lucide-react'

export const roadmap = [
  {
    Icon: PenTool,
    title: 'Collaborative design',
    lead: 'Draw the interface beside the brief.',
    available: true,
    copy: 'Open Design in Workspace to draw screens, reuse components and connect frames into a clickable prototype. Pin comments on the canvas and send a snapshot to Dex for review.',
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
    lead: 'Plan the month together.',
    available: true,
    copy: 'Plot on-site shifts, remote days, half days and leave on your shared calendar. Account Holders can review team coverage, add holidays and lock a month once the schedule is final. The video previews a future way to spot meeting conflicts.',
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

export const chapters = ['Project board', ...roadmap.map(({ title }) => title)]
export const chapterSeconds = 5.5

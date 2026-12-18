import { Blocks, CalendarCheck, PenTool, Route, Sparkles, Video } from 'lucide-react'

export const roadmap = [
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

export const chapters = ['Project board', ...roadmap.map(({ title }) => title)]
export const chapterSeconds = 5.5

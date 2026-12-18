# Workflow benchmark

The first release focuses on taking a task from intake to review and completion. This is a comparison of published product workflows. It does not measure speed, pricing or feature parity. The reference products are [Jira](https://www.atlassian.com/software/jira) and [monday.com](https://monday.com/).

| Decision | Reference | LeadsSync implementation |
| --- | --- | --- |
| Make the handoff visible | [Jira simplified workflow](https://support.atlassian.com/jira-software-cloud/docs/what-is-a-simplified-jira-workflow/) and [monday Kanban](https://support.monday.com/hc/en-us/articles/360000661379-The-Kanban-View) | Four fixed stages. Anyone on the team can advance, return or reopen a task. A review column makes handoff visible. Only Done counts as complete. |
| Give team leads a way to order work | [Jira boards and ranking](https://support.atlassian.com/jira-software-cloud/docs/work-with-boards-in-business-projects/) | Drag a task between adjacent tasks to change its position in manual order. Priority and due-date sorting temporarily change the view. Moving tasks also works via the card menu and editor. |
| Make common changes fast | [monday Kanban card actions](https://support.monday.com/hc/en-us/articles/360000661379-The-Kanban-View) | Create a task directly in a lane. In List, edit the assignee, priority or status without opening a dialog. Keep the checklist, discussion and activity in one detail panel. |
| Keep planning views consistent | [monday board views](https://support.monday.com/hc/en-us/articles/360001267945-The-board-views) and [timeline](https://support.monday.com/hc/en-us/articles/360017206280-The-Timeline-Widget) | Board, List, Timeline and Calendar read the same task records. Timeline uses start and due dates. Calendar shows deadlines. A change from any view updates the others. |
| Keep individual workloads easy to find | [monday board filters](https://support.monday.com/hc/en-us/articles/360003624660-The-Board-Filters) and [Jira filtering](https://support.atlassian.com/jira-software-cloud/docs/filter-issues-on-your-advanced-roadmaps-timeline/) | The dashboard filters deadlines by assignee across projects. Project filters combine assignee, priority, status, tag and search. New tasks inherit selected fields. The dashboard calls out overdue work and progress. |

## How to run a project

1. Create a project and choose a short key. Add work to **To do**, one outcome per task. Add an owner, priority, dates and any acceptance steps.
2. Order upcoming work in manual mode. When someone picks up a task, move it into **In progress**. On the dashboard, choose **Assigned to me** under **Deadlines** to plan the day.
3. When it is ready, move it to **In review**, assign the reviewer and leave a comment with the decision needed. Move it back with specific feedback if work remains.
4. Move accepted work to **Done**. Review completion and overdue work on the dashboard. The team can reopen a task if requirements change.

## Boundaries

The four-stage workflow is deliberately fixed for this first release. Review is a team convention. There are no enforced approvals, sprint planning, dependencies, automation rules, project-level permissions or time tracking yet. Validate whether the team needs a separate backlog and sprint cadence before adding that complexity. All members of a workspace can see every project there.

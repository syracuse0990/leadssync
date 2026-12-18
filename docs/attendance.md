# Attendance

Open **Workspace → Attendance** or visit [the calendar](https://rust.leadstasker.online/#attendance). In Administration, choose **Attendance** and select an active customer account. The workflow follows the schedule planner from Leadstasker revision `34aef75`. LeadsSync uses a workspace where the original used a department. This is a planning calendar. It does not record actual time worked or calculate payroll.

## Planning a month

- Use the previous and next arrows to browse months. Select the month title or **Today** to return to the current month. Today's date uses Manila time. Enter planned times as local clock times on one day.
- Select a date for its schedule or a bar to edit it. The plus button and **Plot a shift** create shifts. Choose On-site, Remote, Leave or Half day, set a time and enter a note. Notes appear on the shared calendar, so keep sensitive details out of them.
- Set a start and end date to plot multiple days. Optionally skip weekends. Existing overlapping shifts and later locked months are skipped in a range. A locked start month or a range with no available days is rejected. Holidays are visual markers and do not automatically skip dates.
- Matching user, type and start/end times on consecutive dates form a run, even when notes differ. Dragging moves the run and keeps each note. Use the date fields to move or resize a run with a keyboard or touch. Choose **This day only** to change one date. Applying a note to the entire run replaces the notes on all included dates.
- Weeks start on Monday. Bars continue across weeks. Expand crowded weeks using **+N more**. Pick a personal schedule color for on-site and remote shifts. Leave and half days have distinct colors.
- The summary counts plotted members, shift types, leave and missing schedules. Daily and monthly totals use the scheduled time span, including scheduled absences. No break or payroll rules are applied.

## Access

| Role | Scope |
| --- | --- |
| User | View the team calendar, including shift notes, and plot, edit, move or remove own shifts in unlocked months. |
| Account Holder | Manage their workspace's schedules, review the summary, manage holidays and lock or unlock a month. |
| Super Admin | Select an active customer workspace in Administration and manage its calendar. Shifts must belong to a member of that workspace. |

Suspended members with existing shifts remain visible for that period. Managers can remove their shifts. A suspended workspace is unavailable. Locks prevent all roles from changing shifts in that month, including runs crossing a month boundary. Holiday maintenance and color choices are independent of shift locks.

The built-in Philippine calendar follows the reference's fixed dates, Maundy Thursday, Good Friday and the last Monday in August. Use **Holidays** for annually proclaimed, local or special dates. Adding a custom holiday on the same date updates that workspace's custom marker. National markers cannot be removed.

## HTTP interface

All routes are under `/api`. Use the existing session cookie and send `X-LeadsSync: 1` on writes. Customer scope comes from the session. The Super Admin must include `workspaceId` in the query string on each calendar request. Identifiers are UUIDs. Dates are `YYYY-MM-DD`, months are `YYYY-MM`, and times are `HH:mm` in 24-hour format.

| Method and path | Request and result |
| --- | --- |
| GET `/attendance?month=2026-12` | Members, shifts, holidays, personal color and lock metadata. Includes surrounding days needed for full weeks and actual run bounds. |
| POST `/attendance` | Create shifts and return `{created, skipped}`. |
| PUT or DELETE `/attendance/{id}` | Update or remove a single shift. |
| PUT or DELETE `/attendance/run/{id}` | Update, move, resize or remove the whole run containing this entry. |
| PATCH `/attendance/{id}/move` | Supply `{date}`. Shift the entire run by the distance between the anchor entry and the target date. |
| POST `/attendance/lock` or `/attendance/unlock` | Supply `{month}`. |
| POST `/attendance/holidays` | Supply `{date,name,type}`, with type `local` or `special`. |
| DELETE `/attendance/holidays/{id}` | Delete one custom holiday. |
| PATCH `/preferences/attendance-color` | Supply `{color}` as a six-digit hex value including the leading #. |

Example creation for the signed-in customer user follows. Managers may supply a member's `userId`. Super Admin must specify one.

```json
{
  "date": "2026-12-07",
  "endDate": "2026-12-11",
  "startTime": "09:00",
  "endTime": "18:00",
  "type": "remote",
  "note": "Customer support",
  "skipWeekends": true
}
```

The API supports `office`, `remote`, `leave` and `half_day`. Notes must contain 1–255 characters. The supported years are 2000–2100 and a plotted range can span up to 63 inclusive dates. The end time must be after the start. Adjacent shifts are allowed. Runs are edited atomically after checking the original and target dates. A workspace row lock serializes schedule writers.

Successful mutations return HTTP 204 except creation. A locked month returns 423, conflicts and invalid inputs return 422, unauthorized changes return 403 and unknown scoped identifiers return 404. The client reloads the selected month after writes, on tab return and every 30 seconds while visible.

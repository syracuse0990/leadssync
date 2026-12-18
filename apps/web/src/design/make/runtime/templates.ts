import type { AppSpec, Field } from './spec'
function field(
  id: string,
  label: string,
  type: Field['type'] = 'text',
  required = true,
  options: string[] = [],
): Field {
  return { id, label, type, required, options }
}

export function template(kind: AppSpec['kind']): AppSpec {
  if (kind === 'form')
    return {
      kind,
      title: 'Design feedback',
      subtitle: 'Help us refine this week’s prototype. What worked well and what would you change?',
      accent: '#9a4627',
      action: 'Send feedback',
      fields: [
        field('experience', 'How did the flow feel?', 'select', true, [
          'Effortless',
          'Mostly clear',
          'A little confusing',
          'Difficult',
        ]),
        field('feedback', 'What would you improve?'),
        field('team', 'Your team', 'text', false),
        field('followUp', 'I can join a follow-up review', 'checkbox', false),
      ],
      records: [],
      formula: '',
      resultLabel: '',
    }
  if (kind === 'calculator')
    return {
      kind,
      title: 'Project estimate',
      subtitle: 'Set your hours and rate to draft a client quote.',
      accent: '#08735d',
      action: 'Save estimate',
      fields: [
        field('hours', 'Hours', 'number'),
        field('rate', 'Hourly rate ($)', 'number'),
        field('expenses', 'Expenses ($)', 'number', false),
        field('discount', 'Discount (%)', 'number', false),
      ],
      records: [{ hours: '36', rate: '85', expenses: '150', discount: '10' }],
      formula: '(hours * rate + expenses) * (1 - discount / 100)',
      resultLabel: 'Estimated total (USD)',
    }
  return {
    kind,
    title: 'Studio pipeline',
    subtitle: 'Keep design work moving from brief to launch.',
    accent: '#5644c7',
    action: 'New project',
    fields: [
      field('project', 'Project name'),
      field('stage', 'Stage', 'select', true, ['Planned', 'In progress', 'Ready']),
      field('lead', 'Project lead', 'text', false),
      field('due', 'Due date', 'date', false),
    ],
    records: [
      { project: 'Partner portal', stage: 'Planned', lead: 'Mika Cruz', due: '2027-01-22' },
      { project: 'Spring collection', stage: 'Planned', lead: 'Sam Tan', due: '2027-01-25' },
      { project: 'Checkout redesign', stage: 'In progress', lead: 'Alex Reyes', due: '2027-01-16' },
      { project: 'Editorial templates', stage: 'In progress', lead: 'Mika Cruz', due: '2027-01-18' },
      { project: 'Brand guidelines', stage: 'Ready', lead: 'Jo Hill', due: '2027-01-08' },
    ],
    formula: '',
    resultLabel: '',
  }
}

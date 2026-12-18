export const limits = { Words: 400, Sentences: 30, Paragraphs: 6 }
export type Unit = keyof typeof limits

const lines = [
  'Lorem ipsum dolor sit amet, consectetur adipiscing elit.',
  'Sed do eiusmod tempor incididunt ut labore et dolore magna aliqua.',
  'Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat.',
  'Duis aute irure dolor in reprehenderit in voluptate velit esse cillum dolore eu fugiat nulla pariatur.',
  'Excepteur sint occaecat cupidatat non proident, sunt in culpa qui officia deserunt mollit anim id est laborum.',
  'Nunc lobortis ante at odio faucibus, nec lacinia enim tempor.',
  'Fusce cursus erat vitae neque ultrices, sit amet rhoncus diam vulputate.',
  'Pellentesque ullamcorper velit ac sem facilisis sagittis.',
  'Curabitur lobortis eros at quam suscipit semper.',
  'Maecenas vitae odio pulvinar, finibus ipsum quis, mattis urna.',
  'Morbi eu mauris vel erat dignissim dapibus quis id libero.',
  'Donec tempus nulla id sem aliquam sollicitudin.',
  'Aenean a magna nec sem tincidunt luctus.',
]
export function lorem(unit: Unit, value: number, variation = 0) {
  const n = Math.max(1, Math.min(limits[unit], Math.floor(value) || 1))
  const sentence = (i: number) => lines[(i + variation) % lines.length]
  const sentences = (length: number, start = 0) =>
    Array.from({ length }, (_, i) => sentence(i + start)).join(' ')
  if (unit === 'Paragraphs') return Array.from({ length: n }, (_, i) => sentences(4, i * 4)).join('\n\n')
  if (unit === 'Sentences') return sentences(n)
  const words = sentences(Math.ceil(n / 6))
    .split(' ')
    .slice(0, n)
    .join(' ')
    .replace(/[,.]$/, '')
  return words + (n >= 6 ? '.' : '')
}

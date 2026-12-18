// Match the API's Unicode first-letter rule. Leave spaces alone while typing.
export function capitalizeModuleName(name: string) {
  return name.replace(/\p{Alphabetic}/u, (letter) => letter.toUpperCase())
}

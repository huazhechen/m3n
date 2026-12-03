import { loadablePage } from './loadable-page'

export const homeDocumentation = loadablePage(() => import('../components/HomeDocumentation').then(module => module.HomeDocumentation))

export function isHomeDocumentation(search: string) {
  const documentId = new URLSearchParams(search).get('doc')
  return documentId === 'guide' || documentId === 'manual'
}

import { createElement, lazy, useState, type ComponentType } from 'react'

export function loadablePage<Props extends object>(load: () => Promise<ComponentType<Props>>) {
  let ready: ComponentType<Props> | undefined
  let pending: Promise<ComponentType<Props>> | undefined
  const preload = () => pending ??= load().then(page => ready = page)
  const LazyPage = lazy(() => preload().then(page => ({ default: page })))
  function Page(props: Props) {
    // React.lazy would suspend on its first render even after the import resolved.
    const [Component] = useState(() => ready ?? LazyPage)
    return createElement(Component, props)
  }
  return { Page, preload }
}

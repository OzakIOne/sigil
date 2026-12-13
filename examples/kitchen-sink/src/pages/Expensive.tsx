/** Code-split with `Route.lazy`: this module loads the first time the route is visited (or hovered). */
export default function Expensive() {
  return (
    <p>
      I am an "expensive" component... which really just means that I was
      code-split.
    </p>
  )
}

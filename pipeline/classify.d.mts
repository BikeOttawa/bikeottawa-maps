/** Types for the web app, which redraws a way edited from its card as the tiles will draw it. */
export function classifyWay(
  tags: Record<string, string>,
): { props: Record<string, string | number | boolean>; minzoom: number } | null

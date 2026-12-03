// Decorative marker: the course name next to it carries the meaning, so screen readers skip it.
export function CourseDot({ tone }: { tone?: number }) {
  return tone === undefined ? null : <i className={'course-dot tone-' + tone} aria-hidden="true"/>;
}

export function OrbitMark({
  className,
  animated: _animated = false,
}: {
  className?: string;
  animated?: boolean;
}) {
  return (
    <svg
      viewBox="0 0 40 40"
      role="img"
      aria-label="ORBIT mark"
      className={className}
      data-animated={_animated || undefined}
    >
      <g transform="rotate(-35 20 20)">
        <ellipse
          cx="20"
          cy="20"
          rx="15"
          ry="7"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
        />
      </g>
      <circle cx="20" cy="20" r="4.25" fill="none" stroke="currentColor" strokeWidth="1.4" />
      <circle cx="33" cy="11" r="2.7" fill="#b8a4ff" />
    </svg>
  );
}

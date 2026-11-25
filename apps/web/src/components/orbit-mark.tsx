export function OrbitMark({
  className,
  animated = false,
}: {
  className?: string;
  animated?: boolean;
}) {
  return (
    <svg viewBox="0 0 200 200" role="img" aria-label="ORBIT mark" className={className}>
      <g transform="rotate(-25 100 100)">
        <ellipse
          cx="100"
          cy="100"
          rx="82"
          ry="38"
          fill="none"
          stroke="currentColor"
          strokeWidth="6"
        />
      </g>
      <g
        className={animated ? "orbit-dot" : undefined}
        transform={animated ? undefined : "rotate(-25 100 100)"}
      >
        <circle cx="182" cy="100" r="13" fill="var(--saffron)" />
      </g>
    </svg>
  );
}

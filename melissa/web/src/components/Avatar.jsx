export default function Avatar({ size = 48, state = 'idle', className = '' }) {
  return (
    <span
      className={`avatar avatar--${state} ${className}`.trim()}
      style={{ '--avatar-size': `${size}px` }}
    >
      <span className="avatar__frame">
        <img src="/avatar/melissa.jpg" alt="Melissa" draggable="false" />
      </span>
      <span className="avatar__ring" aria-hidden="true" />
      {state === 'speaking' && size >= 60 ? (
        <span className="avatar__eq" aria-hidden="true">
          <i />
          <i />
          <i />
          <i />
        </span>
      ) : null}
    </span>
  );
}

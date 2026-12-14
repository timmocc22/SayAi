import "./index.less";

export function BrandMark() {
  return (
    <span className="brand-mark-wrap" aria-hidden="true">
      <svg className="brand-mark" viewBox="0 0 24 24" fill="none">
        <rect x="2.5" y="4.5" width="19" height="15" rx="4" stroke="#FAFAFA" strokeWidth="1.75" />
        <path d="M10 9.1L15.6 12L10 14.9V9.1Z" fill="#FAFAFA" />
      </svg>
    </span>
  );
}

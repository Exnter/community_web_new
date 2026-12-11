type LoadMoreButtonProps = {
  label: string
  loadingLabel: string
  loading?: boolean
  disabled?: boolean
  meta?: string
  onClick: () => void
}

export function LoadMoreButton({
  label,
  loadingLabel,
  loading = false,
  disabled = false,
  meta,
  onClick,
}: LoadMoreButtonProps) {
  return (
    <div className="load-more-bar">
      {meta && <span className="load-more-meta num">{meta}</span>}
      <button
        type="button"
        className="btn-white btn-sm"
        onClick={onClick}
        disabled={disabled || loading}
        aria-busy={loading}
      >
        {loading && <span className="loading-spinner" aria-hidden="true" />}
        <span>{loading ? loadingLabel : label}</span>
      </button>
    </div>
  )
}

export default LoadMoreButton

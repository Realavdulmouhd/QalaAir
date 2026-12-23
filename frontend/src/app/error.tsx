"use client";

export default function Error({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="notice notice--bad" role="alert">
      <strong>This page failed to render.</strong>
      <p>No data is shown in its place. <button type="button" onClick={reset}>Try again</button></p>
    </div>
  );
}

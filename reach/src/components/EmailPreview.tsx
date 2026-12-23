/** Renders an email exactly as it will be sent. HTML goes in a fully sandboxed iframe (no scripts, no same-origin). */
export function EmailPreview({ html, text, isHtmlTemplate, height = 520 }: { html: string; text: string; isHtmlTemplate: boolean; height?: number }) {
  if (isHtmlTemplate) {
    return (
      <iframe
        title="Email preview"
        sandbox=""
        srcDoc={html}
        className="w-full rounded-lg border border-line bg-white"
        style={{ height }}
      />
    );
  }
  return <pre className="whitespace-pre-wrap rounded-lg border border-line bg-white p-5 font-sans text-sm leading-relaxed">{text}</pre>;
}

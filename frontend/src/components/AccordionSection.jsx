export function AccordionSection({ id, open, onToggle, title, sectionClassName = "", children }) {
  return (
    <div className={`accordion-section ${sectionClassName} ${open ? "accordion-section--open" : ""}`.trim()}>
      <button type="button" className="accordion-section-header" onClick={() => onToggle(id)} aria-expanded={open}>
        <span>{title}</span>
        <span className="accordion-section-icon" aria-hidden="true">{open ? "▼" : "▶"}</span>
      </button>
      {open && <div className="accordion-section-body">{children}</div>}
    </div>
  );
}

export function DataTable({ data, columnLabels }) {
  if (!data || !data.rows || data.rows.length === 0) {
    return <div className="empty">No data</div>;
  }
  const columns = data.columns || Object.keys(data.rows[0]);
  const getLabel = (col) => (columnLabels && columnLabels[col]) ? columnLabels[col] : col;
  return (
    <div className="table-wrapper data-preview-table-wrapper">
      <table className="data-preview-table">
        <thead>
          <tr>
            {columns.map((col) => (
              <th key={col}>{getLabel(col)}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.rows.map((row, index) => (
            <tr key={index}>
              {columns.map((col) => (
                <td key={`${index}-${col}`}>{String(row[col] ?? "")}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

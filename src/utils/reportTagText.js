const withReportTags = (label, report) =>
  report.tagLabels && report.tagLabels.length ? `${label} | Tag: ${report.tagLabels.join(', ')}` : label;

module.exports = { withReportTags };

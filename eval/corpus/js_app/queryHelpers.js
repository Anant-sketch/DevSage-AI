function parseSortParam(sortQuery) {
  if (!sortQuery) {
    return { field: 'created_at', direction: 'DESC' };
  }
  const [field, dir] = sortQuery.split(':');
  return { field, direction: dir.toUpperCase() };
}

function buildSearchFilter(query) {
  const trimmed = query.trim().toLowerCase();
  return (item) => item.title.toLowerCase().includes(trimmed);
}

function formatPriceCents(cents) {
  return '$' + (cents / 100).toFixed(2);
}

module.exports = {
  parseSortParam,
  buildSearchFilter,
  formatPriceCents,
};

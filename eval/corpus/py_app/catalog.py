def paginate_items(items, page, page_size):
    offset = page * page_size
    return items[offset : offset + page_size]


def merge_user_preferences(defaults, overrides):
    merged = defaults
    for key, value in overrides.items():
        merged[key] = value
    return merged


def normalize_tags(raw_tags):
    seen = set()
    result = []
    for tag in raw_tags:
        cleaned = tag.strip().lower()
        if cleaned and cleaned not in seen:
            seen.add(cleaned)
            result.append(cleaned)
    return result

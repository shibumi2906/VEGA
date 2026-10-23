"""Validate a Chrome layout manifest before handing the PDF to later preflight."""
def validate_manifest(manifest):
    if manifest.get('issues'):
        raise ValueError('LAYOUT_PREFLIGHT_BLOCKED')
    pages = manifest.get('pages')
    if not isinstance(pages, int) or pages < 1 or not manifest.get('fontHashes'):
        raise ValueError('LAYOUT_MANIFEST_INVALID')
    for key in ('blockPages', 'notePages'):
        for page in manifest.get(key, {}).values():
            if not isinstance(page, int) or not 1 <= page <= pages:
                raise ValueError('LAYOUT_PAGE_REF_INVALID')
    return {'valid': True, 'pages': pages}

"""Inventory described and missing command families; not a server/OpenAPI generator."""
import csv
import hashlib
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[2]
EXTRA = '''
POST /v1/invitations
POST /v1/invitations/{id}/revoke
POST /v1/invitations/accept
POST /v1/auth/login
POST /v1/auth/logout
POST /v1/auth/password-reset/request
POST /v1/auth/password-reset/confirm
POST /v1/auth/password/change
POST /v1/auth/email/change
POST /v1/auth/email/confirm
GET /v1/auth/sessions
DELETE /v1/auth/sessions/{id}
POST /v1/auth/sessions/revoke-all
POST /v1/auth/mfa/enroll
POST /v1/auth/mfa/confirm
POST /v1/auth/mfa/challenge
POST /v1/auth/mfa/recover
POST /v1/service-accounts
POST /v1/service-accounts/{id}/rotate
POST /v1/service-accounts/{id}/revoke
GET /v1/memberships
POST /v1/memberships/{id}/block
GET /v1/projects
POST /v1/projects/{id}/archive
POST /v1/projects/{id}/restore
POST /v1/projects/{id}/duplicate
POST /v1/projects/{id}/deletion-requests
POST /v1/deletion-requests/{id}/cancel
GET /v1/projects/{id}/members
POST /v1/projects/{id}/members
DELETE /v1/projects/{id}/members/{membership_id}
GET /v1/projects/{id}/grants
POST /v1/projects/{id}/grants
DELETE /v1/grants/{id}
POST /v1/canon/snapshots/{id}/approve
GET /v1/canon/snapshots/{id}/diff
POST /v1/canon/timeline-events
POST /v1/canon/knowledge-states
GET /v1/works
POST /v1/works/{id}/branches
GET /v1/works/{id}/working-document
POST /v1/working-documents/{id}/commands
POST /v1/working-documents/{id}/collaboration-ticket
POST /v1/revisions/{id}/merge
POST /v1/revisions/{id}/export
POST /v1/revisions/approve-bundle
GET /v1/comments
POST /v1/comments
POST /v1/comments/{id}/replies
POST /v1/comments/{id}/resolve
POST /v1/suggestions
POST /v1/suggestions/{id}/accept
POST /v1/suggestions/{id}/reject
GET /v1/tasks
POST /v1/tasks
PATCH /v1/tasks/{id}
GET /v1/notifications
POST /v1/notifications/{id}/read
PATCH /v1/notification-preferences
GET /v1/assets
POST /v1/assets/{id}/versions
POST /v1/uploads/{id}/finalize
GET /v1/uploads/{id}
PUT /v1/uploads/{id}/content
GET /v1/assets/{id}/download
POST /v1/rights-holders
POST /v1/licenses
POST /v1/evidence-documents
GET /v1/licenses/{id}/usages
POST /v1/similarity-findings
POST /v1/generation-quotes
GET /v1/budgets
POST /v1/budgets
PATCH /v1/budgets/{id}
GET /v1/usage
GET /v1/model-routes
POST /v1/model-routes
POST /v1/jobs/{id}/retry
POST /v1/jobs/{id}/reconcile
POST /v1/adaptations/{id}/mapping
POST /v1/adaptations/{id}/plan
POST /v1/adaptations/{id}/approve-plan
POST /v1/impact-plans/{id}/execute
POST /v1/canon/promotions
GET /v1/search
GET /v1/reports
GET /v1/audit-events
POST /v1/glossaries
POST /v1/translation-memories
PATCH /v1/translation-segments/{id}
GET /v1/language-editions/{id}/layout
POST /v1/production-profiles
POST /v1/project-packages
POST /v1/project-package-imports
GET /v1/project-package-imports/{id}/review
POST /v1/project-package-imports/{id}/commit
POST /v1/channels
GET /v1/distributions/{id}
POST /v1/distributions/{id}/recall
GET /v1/distributions/{id}/statistics
POST /v1/webhook-subscriptions
POST /v1/webhook-deliveries/{id}/redeliver
'''


def build():
    found = {}
    pattern = r'\b(GET|POST|PUT|PATCH|DELETE) (/v1/[A-Za-z0-9_{}?=/.-]+)'
    for name in ['docs/06_API_события_и_интеграции.md', '05_API_события_и_задания.txt']:
        for method, path in re.findall(pattern, (ROOT / name).read_text(encoding='utf-8')):
            path = path.rstrip('.')
            found.setdefault((method, path.split('?')[0]), set()).add(name)
    for method, path in re.findall(pattern, EXTRA):
        found.setdefault((method, path), set()).add('docs/19_Техническая_спецификация.md')
    # Every studio needs manual read/write/version/validation/export, not only AI output.
    for resource in ['books', 'visual-documents', 'comics', 'coloring-documents', 'education-documents',
                     'product-layouts', 'storyboards', 'media-timelines', 'narrative-graphs', 'layout-documents']:
        for method, suffix in [('POST', ''), ('GET', '/{id}'), ('PATCH', '/{id}'),
                               ('POST', '/{id}/validate'), ('POST', '/{id}/export')]:
            found.setdefault((method, '/v1/' + resource + suffix), set()).add('docs/19_Техническая_спецификация.md §13')
    rows = []
    for index, ((method, path), sources) in enumerate(sorted(found.items()), 1):
        module = path.split('/')[2]
        permission = module + ('.read' if method == 'GET' else '.write')
        if 'approve' in path or (method == 'POST' and path == '/v1/releases'):
            permission = 'project.approve (current approver only)'
        if '/auth/' in path or '/invitations/accept' in path:
            permission = 'identity flow: purpose-bound token/session; see specification §6'
        key = hashlib.sha256(f'{method} {path}'.encode()).hexdigest()[:12]
        rows.append({'catalog_id': f'OP-{key}', 'method': method, 'path': path,
                     'action_family': module, 'permission_intent': permission,
                     'sources': ';'.join(sorted(sources)), 'formal_status': 'requires_full_OpenAPI_and_contract_tests',
                     'implementation_status': 'not_implemented',
                     'notes': 'Inventory of required actions; not a claim of current server support. Stable operationId/DTO/errors finalized before implementation.'})
    with (ROOT / 'docs/contracts/operation-catalog.csv').open('w', encoding='utf-8', newline='') as stream:
        writer = csv.DictWriter(stream, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)
    print(f'Catalogued {len(rows)} distinct HTTP method/path intents; full contract formalization remains pending')


if __name__ == '__main__':
    build()

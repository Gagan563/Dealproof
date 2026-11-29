"""Regression coverage for incorrect terms, private editing and version-specific consent."""
import sqlite3
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing

import pytest
from fastapi.testclient import TestClient
import app as m
from conftest import approve

COMPLETE = ('50 shirts at Rs. 350.75 each. Transport Rs. 500.25. Advance 100%. '
            'Delivery to 12 M.G. Road on 5 December 2026. Balance in 15 days.')


@pytest.fixture()
def api(tmp_path, monkeypatch):
    monkeypatch.setattr(m, 'DB', str(tmp_path / 'regression.db'))
    monkeypatch.delenv('GROQ_API_KEY', raising=False)
    return TestClient(m.app)


def order(api, text=COMPLETE):
    response = api.post('/api/orders', json={'text': text})
    assert response.status_code == 200, response.text
    o = response.json()
    api.headers['Authorization'] = 'Bearer ' + o['owner_token']
    return o


@pytest.mark.parametrize('original,replacement,field,value', [
    ('50 shirts', '50 shirts, no make that 60 shirts', 'qty', '60'),
    ('Transport Rs. 500.25', 'Transport Rs. 500.25, actually transport free', 'transport', 'free'),
    ('Transport Rs. 500.25', 'Transport free, actually transport Rs. 500.25', 'transport', '500.25'),
])
def test_spoken_conflicts_block_approval_until_resolved(api, original, replacement, field, value):
    o = order(api, COMPLETE.replace(original, replacement))
    assert any(q['k'] == field and q.get('conflict') for q in o['questions'])
    assert approve(api, o['links']['buyer']).status_code == 409
    resolved = api.post(f"/api/orders/{o['id']}/answer", json={'field': field, 'value': value}).json()
    assert resolved['version'] == 2
    assert not resolved['questions']
    assert approve(api, o['links']['buyer']).status_code == 200


@pytest.mark.parametrize('date,expected', [('2026-12-05', '2026-12-05'), ('2026-02-31', None)])
def test_transcript_iso_date_is_never_partially_extracted(api, date, expected):
    o = order(api, COMPLETE.replace('5 December 2026', date))
    assert o['fields'].get('delivery') == expected
    assert any(q['k'] == 'delivery' for q in o['questions']) == (expected is None)


@pytest.mark.parametrize('value', ['1k', '500abc', 'abc500', '350.75k'])
def test_numeric_suffixes_are_rejected_without_changing_order(api, value):
    o = order(api)
    path = f"/api/orders/{o['id']}"
    assert api.post(path + '/answer', json={'field': 'price', 'value': value}).status_code == 422
    assert api.get(path).json()['version'] == o['version']
    transcript = order(api, COMPLETE.replace('350.75 each', value + ' each'))
    assert 'price' not in transcript['fields']


def test_decimal_prices_full_advance_address_and_readback(api):
    o = order(api)
    assert o['status'] == 'awaiting_approval'
    assert o['fields']['price'] == '350.75'
    assert o['fields']['advance'] == 100
    assert o['fields']['address'] == '12 M.G. Road'
    assert o['money'] == {'goods': '17537.50', 'transport': '500.25', 'grand': '18037.75', 'advance': '18037.75', 'final': True}
    for term in ('5 December 2026', '12 M.G. Road', 'Balance in 15 days', '500.25', '18,037.75'):
        assert term in o['readback']
    assert api.post(f"/api/orders/{o['id']}/answer", json={'field': 'price', 'value': '400.55'}).json()['money']['goods'] == '20027.50'


def test_stale_approval_does_not_approve_new_version(api):
    o = order(api)
    token = o['links']['buyer']
    displayed = api.get(f'/api/t/{token}').json()['version']
    edited = api.post(f"/api/orders/{o['id']}/answer", json={'field': 'qty', 'value': '60'}).json()
    response = api.post(f'/api/t/{token}/approve', json={'version': displayed})
    assert response.status_code == 409
    assert edited['version'] == 2
    assert api.get(f'/api/t/{token}').json()['approvals']['buyer'] is None
    assert api.post(f'/api/t/{token}/approve').status_code == 422
    assert approve(api, token).json()['approvals']['buyer']


def test_access_is_private_and_parties_cannot_edit(api):
    o = order(api)
    path = f"/api/orders/{o['id']}"
    owner = api.headers.pop('Authorization')
    for bearer in ('', 'Bearer wrong', 'Bearer ' + o['links']['buyer'], 'Bearer ' + o['links']['seller']):
        headers = {'Authorization': bearer}
        assert api.get(path, headers=headers).status_code == 403
        assert api.post(path + '/answer', headers=headers, json={'field': 'price', 'value': '1'}).status_code == 403
        assert api.post(path + '/correct', headers=headers, json={'text': 'price 1'}).status_code == 403
    assert api.get(path + '/receipt').status_code == 403
    assert api.get(path + '/receipt', headers={'Authorization': 'Bearer ' + o['links']['buyer']}).status_code == 200
    assert api.get(f"/api/t/{o['links']['buyer']}").json()['role'] == 'buyer'
    other = order(api)
    assert api.get(path).status_code == 403  # Another order's owner cannot access this one.
    restored = api.get(path, headers={'Authorization': owner}).json()
    assert restored['links'] == o['links']
    assert 'owner_token' not in api.get(f"/api/t/{o['links']['seller']}").json()


@pytest.mark.parametrize('field,value', [('qty', '-5'), ('qty', '0'), ('qty', '1.5'), ('qty', '1000000001'),
    ('price', '-1'), ('price', '9' * 40), ('price', '350.755'), ('price', '1e10'),
    ('advance', '150'), ('advance', '-10'), ('transport', '-500'), ('transport', 'free or 500 or 600'),
    ('delivery', '31/02/2026'), ('delivery', 'not sure'), ('balance', 'unknown'), ('balance', 'Balance')])
def test_invalid_answers_do_not_change_or_break_order(api, field, value):
    o = order(api)
    path = f"/api/orders/{o['id']}"
    assert api.post(path + '/answer', json={'field': field, 'value': value}).status_code == 422
    current = api.get(path)
    assert current.status_code == 200
    assert current.json()['version'] == o['version']
    assert current.json()['fields'] == o['fields']


@pytest.mark.parametrize('field,value,expected', [('transport', 'not free, 500', 500), ('price', '1,23,456.75', '123456.75'),
    ('advance', '100%', 100), ('advance', 'half', 50), ('qty', '1,000', 1000), ('transport', 'free', 0),
    ('delivery', '29/02/2028', '29/02/2028'), ('balance', 'on delivery', 'on delivery')])
def test_supported_answers(field, value, expected):
    assert m.parse_val(field, value) == expected


@pytest.mark.parametrize('text,field,expected', [('transport 600.50', 'transport', '600.50'),
    ('advance 25%', 'advance', 25), ('delivery 12/12/2026', 'delivery', '12/12/2026'),
    ('address 12 M.G. Road', 'address', '12 M.G. Road'), ('balance on delivery', 'balance', 'on delivery'),
    ('product blue shirts', 'product', 'blue shirts'), ('price 400.50', 'price', '400.50'), ('make it 60', 'qty', 60)])
def test_correction_targets_the_named_field(api, text, field, expected):
    o = order(api)
    response = api.post(f"/api/orders/{o['id']}/correct", json={'text': text})
    assert response.status_code == 200, response.text
    fields = response.json()['fields']
    assert fields[field] == expected
    for k, v in o['fields'].items():
        if k != field:
            assert fields[k] == v


def test_ambiguous_correction_is_rejected(api):
    o = order(api)
    path = f"/api/orders/{o['id']}/correct"
    for text in ('change it', 'transport 500 and price 400', 'delivery tomorrow'):
        assert api.post(path, json={'text': text}).status_code == 422


def test_spoken_price_conflict_can_be_resolved_with_original_value(api):
    o = order(api, COMPLETE.replace('350.75 each', '350.75 each, no make that Rs. 400'))
    assert any(q['k'] == 'price' and q.get('conflict') for q in o['questions'])
    assert approve(api, o['links']['buyer']).status_code == 409
    v = api.post(f"/api/orders/{o['id']}/answer", json={'field': 'price', 'value': '350.75'}).json()
    assert not v['questions'] and v['version'] == 2


def test_original_quantity_resolves_size_conflict(api):
    o = order(api, COMPLETE.replace('50 shirts', '50 shirts, 30 medium and 30 large'))
    assert o['questions'][0]['conflict']
    v = api.post(f"/api/orders/{o['id']}/answer", json={'field': 'qty', 'value': '50'}).json()
    assert v['version'] == 2 and not v['questions']
    assert 'sizes' not in v['fields']
    assert v['evidence']['qty'] == 'Answered: 50'


def test_invalid_transcript_terms_remain_questions(api):
    o = order(api, COMPLETE.replace('5 December 2026', '31/02/2026').replace('Balance in 15 days', 'Balance unknown'))
    assert {'delivery', 'balance'} <= {q['k'] for q in o['questions']}
    assert approve(api, o['links']['buyer']).status_code == 409


def test_unrelated_ai_numbers_are_not_order_terms(api, monkeypatch):
    monkeypatch.setattr(m.ai, 'llm_extract', lambda text: {'price': 15, 'qty': 12})
    o = order(api, 'Delivery 15/12/2026')
    assert 'price' not in o['fields'] and 'qty' not in o['fields']
    assert {'price', 'qty'} <= {q['k'] for q in o['questions']}


def test_missing_order_returns_404(api):
    assert api.get('/api/orders/missing').status_code == 404
    assert api.post('/api/orders/missing/answer', json={'field': 'qty', 'value': '5'}).status_code == 404
    assert api.post('/api/orders/missing/correct', json={'text': 'price 5'}).status_code == 404


def test_concurrent_edits_keep_unique_versions(api):
    o = order(api)
    def edit(value):
        with TestClient(m.app) as client:
            return client.post(f"/api/orders/{o['id']}/answer", headers={'Authorization': 'Bearer ' + o['owner_token']},
                               json={'field': 'qty', 'value': str(value)})
    with ThreadPoolExecutor(max_workers=4) as pool:
        responses = list(pool.map(edit, [60, 70, 80, 90]))
    assert all(r.status_code == 200 for r in responses)
    assert sorted(r.json()['version'] for r in responses) == [2, 3, 4, 5]


def test_legacy_schema_migration_preserves_records(api):
    with sqlite3.connect(m.DB) as c:
        c.execute('create table orders(id text primary key, text text, buyer text, seller text)')
        c.execute("insert into orders values('old','original','buyer-token','seller-token')")
    with closing(m.db()) as c:
        row = c.execute("select * from orders where id='old'").fetchone()
        assert row['text'] == 'original' and row['owner'] is None


@pytest.mark.parametrize('value', ['5th December 2026', 'on 5 December 2026', 'December 5, 2026', '2026-12-05'])
def test_delivery_form_accepts_picker_and_common_date_formats(api, value):
    o = order(api)
    response = api.post(f"/api/orders/{o['id']}/answer", json={'field': 'delivery', 'value': value})
    assert response.status_code == 200, response.text
    assert response.json()['fields']['delivery'] == value


@pytest.mark.parametrize('value', ['05/12/2026', 'due on 5 December 2026', 'immediately', 'in 15 days', '15 days later'])
def test_balance_form_accepts_dates_and_payment_timing(api, value):
    o = order(api)
    response = api.post(f"/api/orders/{o['id']}/answer", json={'field': 'balance', 'value': value})
    assert response.status_code == 200, response.text
    assert response.json()['fields']['balance'] == value


def test_form_errors_explain_how_to_finish_order(api):
    o = order(api, '50 shirts at Rs. 350 each. Transport free. Advance half. Address: Market Road.')
    path = f"/api/orders/{o['id']}/answer"
    for field, value, example in [('delivery', 'Monday', '05/12/2026'), ('balance', '15', 'in 15 days')]:
        response = api.post(path, json={'field': field, 'value': value})
        assert response.status_code == 422
        assert example in response.json()['detail']
    for field, value in [('delivery', '2026-12-05'), ('balance', 'on delivery')]:
        response = api.post(path, json={'field': field, 'value': value})
        assert response.status_code == 200, response.text
    assert response.json()['status'] == 'awaiting_approval'
    assert not response.json()['questions']

#!/usr/bin/env python3
"""Test du partage (schéma 27) sur le vrai Supabase, sans toucher au compte du propriétaire.

Deux comptes jouent les rôles :
  - le compte agent (BRAIN_AGENT_EMAIL / BRAIN_AGENT_PASSWORD) crée des éléments À LUI (user_id = agent)
    et les partage : il joue le propriétaire ;
  - le compte de test (BRAIN_TEST_EMAIL / BRAIN_TEST_PASSWORD) joue l'invitée.
Identifiants lus dans l'environnement ou .env.local, jamais affichés.
Tous les éléments créés s'appellent « TEST partage … » et sont mis à la corbeille à la fin, partages retirés.

Usage : python3 scripts/test-partage.py
"""
import json, os, re, subprocess, sys, uuid

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
env = dict(os.environ)
if os.path.exists(f"{ROOT}/.env.local"):
    for line in open(f"{ROOT}/.env.local"):
        m = re.match(r"\s*([A-Z_]+)\s*=\s*['\"]?(.*?)['\"]?\s*$", line)
        if m and m.group(1) not in env:
            env[m.group(1)] = m.group(2)
cfg = open(f"{ROOT}/config.js").read()
URL = re.search(r"url: '(.*?)'", cfg).group(1)
KEY = re.search(r"key: '(.*?)'", cfg).group(1)


def call(method, path, jwt=None, body=None, prefer=None):
    # curl plutôt qu'urllib : le Python de macOS n'a pas toujours les certificats
    cmd = ["curl", "-sS", "-X", method, URL + path, "-H", f"apikey: {KEY}", "-H", "Content-Type: application/json",
           "-H", f"Authorization: Bearer {jwt or KEY}", "-w", "\n%{http_code}"]
    if prefer:
        cmd += ["-H", f"Prefer: {prefer}"]
    if body is not None:
        cmd += ["--data-binary", "@-"]
    out = subprocess.run(cmd, input=json.dumps(body) if body is not None else None,
                         capture_output=True, text=True).stdout
    txt, _, code = out.rpartition("\n")
    try:
        return int(code), json.loads(txt) if txt.strip() else None
    except ValueError:
        return int(code or 0), txt


def login(prefix):
    email, pw = env.get(f"{prefix}_EMAIL"), env.get(f"{prefix}_PASSWORD")
    if not email or not pw:
        sys.exit(f"{prefix}_EMAIL ou {prefix}_PASSWORD manquant dans .env.local")
    st, d = call("POST", "/auth/v1/token?grant_type=password", body={"email": email, "password": pw})
    if st != 200:
        sys.exit(f"Connexion refusée pour {prefix} : {d.get('msg') or d.get('error_description') if isinstance(d, dict) else d}")
    return d["access_token"], d["user"]["id"], email


owner_jwt, owner_id, _ = login("BRAIN_AGENT")
guest_jwt, guest_id, guest_email = login("BRAIN_TEST")

results = []
def check(label, ok, detail=""):
    results.append(ok)
    print(("OK    " if ok else "ÉCHEC ") + label + (f"  ({detail})" if detail and not ok else ""))

st, d = call("POST", "/rest/v1/rpc/brain_status", owner_jwt, {})
schema = d.get("schema") if isinstance(d, dict) else None
if schema is None or schema < 27:
    sys.exit(f"Schéma {schema} sur Supabase : recoller supabase/schema.sql (27 attendu) avant le test.")

ids = {k: str(uuid.uuid4()) for k in ["D", "P", "A", "N", "L", "L2", "X", "T"]}
def item(k, kind, title, parent=None, links=()):
    return {"id": ids[k], "user_id": owner_id, "kind": kind, "title": f"TEST partage {title}",
            "parent_id": ids[parent] if parent else None, "links": [ids[x] for x in links]}

rows = [
    item("D", "area", "domaine"),
    item("P", "project", "projet", "D", links=["L"]),       # projet rangé dans le domaine, lié à la note L
    item("A", "task", "action", "P"),                       # action rangée dans le projet
    item("N", "note", "note sous l'action", "A"),           # 3e niveau : domaine > projet > action > note
    item("L", "note", "note liée au projet", links=["L2"]),  # liée au projet (un saut), elle-même liée à L2
    item("L2", "note", "note liée à la note liée"),          # deux sauts : ne doit PAS suivre
    item("X", "note", "note privée"),                        # sans rapport : jamais visible
    item("T", "task", "action seule"),                       # partagée seule
]
created_by_guest = []
shares = []

def guest_sees():
    st, d = call("GET", "/rest/v1/items?select=id&title=like.TEST%20partage*&status=neq.trashed", guest_jwt)
    return {r["id"] for r in d} if st == 200 else set()

def share(k, role):
    st, d = call("POST", "/rest/v1/rpc/share_item", owner_jwt, {"p_item": ids[k], "p_email": guest_email, "p_role": role})
    if st == 200:
        shares.append(d["id"])
    return st, d

def guest_patch(k, fields):
    st, d = call("PATCH", f"/rest/v1/items?id=eq.{ids[k]}", guest_jwt, fields, prefer="return=representation")
    return st == 200 and isinstance(d, list) and len(d) == 1

try:
    st, d = call("POST", "/rest/v1/items", owner_jwt, rows, prefer="return=minimal")
    check("Le propriétaire crée 8 éléments de test", st in (200, 201), str(d))

    check("Avant partage, l'invitée ne voit rien", guest_sees() == set())

    st, before = call("GET", f"/rest/v1/items?select=id,updated_at&id=eq.{ids['N']}", owner_jwt)
    st, d = share("D", "view")
    check("Partage du domaine en lecture seule", st == 200, str(d))
    seen = guest_sees()
    name = {v: k for k, v in ids.items()}
    want = {ids[k] for k in ["D", "P", "A", "N", "L"]}
    check("Domaine partagé : elle voit domaine, projet, action, note sous l'action, note liée",
          want <= seen, "manque " + ", ".join(name[i] for i in want - seen))
    check("Le lien d'un lien ne suit pas (note L2 cachée)", ids["L2"] not in seen)
    check("La note privée reste cachée", ids["X"] not in seen)
    check("L'action seule n'est pas encore visible", ids["T"] not in seen)
    st, after = call("GET", f"/rest/v1/items?select=id,updated_at&id=eq.{ids['N']}", owner_jwt)
    check("Le partage « touche » les éléments du 3e niveau (synchro de l'invitée)",
          before and after and after[0]["updated_at"] > before[0]["updated_at"])

    check("Lecture seule : elle ne peut pas modifier l'action", not guest_patch("A", {"title": "TEST partage modifiée"}))
    check("Lecture seule : elle ne peut pas modifier la note liée", not guest_patch("L", {"body": "x"}))

    share("D", "edit")
    check("Peut modifier : elle modifie l'action", guest_patch("A", {"body": "modifiée par l'invitée"}))
    check("Peut modifier : elle modifie la note sous l'action", guest_patch("N", {"body": "modifiée par l'invitée"}))
    check("Peut modifier : elle modifie la note liée", guest_patch("L", {"body": "modifiée par l'invitée"}))
    check("Elle ne peut toujours pas modifier la note privée", not guest_patch("X", {"body": "x"}))

    gid = str(uuid.uuid4())
    st, d = call("POST", "/rest/v1/items", guest_jwt,
                 {"id": gid, "user_id": guest_id, "kind": "task", "title": "TEST partage action de l'invitée", "parent_id": ids["P"]},
                 prefer="return=minimal")
    created_by_guest.append(gid)
    check("Elle ajoute une action dans le projet", st in (200, 201), str(d))
    st, d = call("GET", f"/rest/v1/items?select=id&id=eq.{gid}", owner_jwt)
    check("Le propriétaire voit l'action ajoutée par l'invitée", st == 200 and len(d) == 1)

    hid = str(uuid.uuid4())
    st, d = call("POST", "/rest/v1/items", guest_jwt,
                 {"id": hid, "user_id": guest_id, "kind": "note", "title": "TEST partage note de l'invitée", "links": [ids["L2"]]},
                 prefer="return=minimal")
    created_by_guest.append(hid)
    check("Sa propre note liée à un élément caché ne lui ouvre rien",
          ids["L2"] not in guest_sees() and not guest_patch("L2", {"body": "x"}))
    st, d = call("PATCH", f"/rest/v1/items?id=eq.{gid}", guest_jwt, {"parent_id": ids["X"]}, prefer="return=representation")
    check("Elle ne peut pas ranger son action dans la note privée", not (st == 200 and d))

    st, d = share("T", "edit")
    check("Partage d'une action seule", st == 200, str(d))
    check("Elle voit l'action seule", ids["T"] in guest_sees())

    st, d = call("PATCH", f"/rest/v1/items?id=eq.{ids['P']}", owner_jwt, {"links": []}, prefer="return=minimal")
    check("Lien retiré : la note liée disparaît chez elle", ids["L"] not in guest_sees())

    st, d = call("PATCH", f"/rest/v1/items?id=eq.{ids['X']}", owner_jwt, {"links": [ids["A"]]}, prefer="return=minimal")
    check("Note privée liée à l'action (lien posé côté note) : elle devient visible", ids["X"] in guest_sees())
finally:
    for gid in created_by_guest:
        call("PATCH", f"/rest/v1/items?id=eq.{gid}", guest_jwt, {"status": "trashed"}, prefer="return=minimal")
    for sid in shares:
        call("DELETE", f"/rest/v1/shares?id=eq.{sid}", owner_jwt)
    st, _ = call("PATCH", "/rest/v1/items?id=in.(" + ",".join(ids.values()) + ")", owner_jwt,
                 {"status": "trashed"}, prefer="return=minimal")
    left = guest_sees()
    print(f"Nettoyage : éléments TEST à la corbeille ({'ok' if st in (200, 204) else 'erreur ' + str(st)}), "
          f"partages retirés, l'invitée voit encore {len(left)} élément(s).")

print(f"\n{sum(results)}/{len(results)} vérifications réussies.")
sys.exit(0 if all(results) else 1)

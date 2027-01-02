#!/usr/bin/python3
"""Essais de sauvegarde.py avec de fausses données, sans réseau ni trousseau : python3 scripts/test-sauvegarde.py

Première partie : image chiffrée, contrôle, tri des copies, refus. Mac seulement.
Seconde partie : copie puis restauration entre deux bases PostgreSQL locales et temporaires, montées avec
le vrai schema.sql (demande Postgres.app, PostgreSQL 17 ; signalée comme non faite sinon).
"""
import datetime, importlib.util, json, os, re, shutil, subprocess, sys, tempfile

ICI = os.path.dirname(os.path.abspath(__file__))
sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location('sauvegarde', os.path.join(ICI, 'sauvegarde.py'))
S = importlib.util.module_from_spec(spec)
spec.loader.exec_module(S)

BASE = tempfile.mkdtemp(prefix='essai-brain-')
S.DOSSIER, S.LOCAL = os.path.join(BASE, 'icloud'), os.path.join(BASE, 'local')
S.secret = lambda service, compte: 'mot de passe é " d\'essai'
ok = 0


def verifie(nom, vrai):
    global ok
    if not vrai:
        raise SystemExit('ÉCHEC : ' + nom)
    ok += 1
    print('ok ', nom)


def refuse(nom, f):
    try:
        f()
    except S.Echec as e:
        return verifie('%s (%s)' % (nom, str(e)[:70]), True)
    verifie(nom, False)


def image():
    r = os.path.join(BASE, 'r')
    os.makedirs(os.path.join(r, 'base'))
    with open(os.path.join(r, 'base/donnees.sql'), 'w') as f:
        f.write('COPY public.items (id, title) FROM stdin;\n1\tTEST\n2\tCOPY x\n\\.\n\nCOPY auth.users (id) FROM stdin;\n\\.\n')
    m = {'lignes': S.lignes(os.path.join(r, 'base/donnees.sql')), 'fichiers': {c: S.empreinte(os.path.join(r, c)) for c in S.fichiers(r)}}
    verifie('comptage des lignes', m['lignes'] == {'public.items': 2, 'auth.users': 0})
    with open(os.path.join(r, 'manifeste.json'), 'w') as f:
        json.dump(m, f)
    i = os.path.join(BASE, 'i.dmg')
    S.chiffrer(r, i, 'bon é')
    with open(i, 'rb') as f:
        verifie('contenu illisible dans le fichier', b'public.items' not in f.read())
    with S.Ouverte(i, 'bon é') as p:
        verifie('image rouverte et contrôlée', S.controler(p) == m)
    verifie('image refermée', not os.path.exists(p))
    refuse('mauvais mot de passe', lambda: S.Ouverte(i, 'faux').__enter__())
    with open(os.path.join(r, 'base/donnees.sql'), 'a') as f:
        f.write('-- abîmé\n')
    refuse('fichier abîmé détecté', lambda: S.controler(r))


def tri():
    jour = datetime.date(2027, 1, 2)
    noms = ['Brain-%s.dmg' % (jour + datetime.timedelta(n)) for n in range(500)]
    g = sorted(S.a_garder(noms))
    verifie('tri : 30 derniers jours gardés', set(noms[-30:]) <= set(g))
    verifie('tri : 12 mois gardés', len({n[6:13] for n in g}) == 12 and len(g) <= 42)
    verifie('tri : rien à supprimer au début', S.a_garder(noms[:30]) == set(noms[:30]))


COMPTES = """
create table auth.users (id uuid primary key, email text, encrypted_password text, raw_user_meta_data jsonb, created_at timestamptz default now(),
  confirmed_at timestamptz generated always as (created_at) stored);
create table auth.identities (id uuid primary key, user_id uuid references auth.users(id), identity_data jsonb);
"""


def dossier_ferme():
    """macOS refuse de lister le dossier et de supprimer les copies d'une autre app."""
    os.makedirs(S.DOSSIER, exist_ok=True)
    noms = ['Brain-2026-%02d-15.dmg' % m for m in (10, 11, 12)]
    for n in noms:
        open(os.path.join(S.DOSSIER, n), 'w').close()
    S.noter()
    vrai = os.listdir

    def refus(chemin='.'):
        if chemin == S.DOSSIER:
            raise PermissionError(1, 'Operation not permitted')
        return vrai(chemin)
    os.listdir = refus
    try:
        verifie('dossier interdit de lecture : copies connues', S.copies() == noms)
        os.remove(os.path.join(S.DOSSIER, noms[0]))
        verifie('copie retirée à la main : oubliée', S.copies() == noms[1:])
    finally:
        os.listdir = vrai
    for n in noms[1:]:
        os.remove(os.path.join(S.DOSSIER, n))
    S.noter()


FAUX_SUPABASE = S.FAUX_SUPABASE + COMPTES
DONNEES = """
insert into auth.users (id, email, encrypted_password) values ('00000000-0000-0000-0000-000000000001', 'un@essai.test', 'hache-1'), ('00000000-0000-0000-0000-000000000002', 'deux@essai.test', 'hache-2');
insert into auth.identities values ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000001', '{"a":1}');
insert into public.items (id, user_id, kind, title, body, updated_at) select gen_random_uuid(), '00000000-0000-0000-0000-000000000001', 'task', 'TEST é ' || n, E'ligne 1\\nligne 2\\t\\\\.\\nCOPY public.items (id) FROM stdin;', now() from generate_series(1, 300) n;
insert into public.items (id, user_id, kind, title) values ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-000000000001', 'project', 'TEST projet');
update public.items set parent_id = '00000000-0000-0000-0000-0000000000b1' where kind = 'task';
insert into public.shares (item_id, owner_id, user_id) values ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000002');
insert into public.prefs (user_id, data) values ('00000000-0000-0000-0000-000000000001', '{"x":"é"}');
insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values ('00000000-0000-0000-0000-000000000001', 'https://essai.test', 'a', 'b');
update public.push_config set project_url = 'https://ancien.test';
insert into storage.objects (bucket_id, name, metadata) values ('captures', 'inbox/clé/photo 1.jpg', '{"mimetype":"image/jpeg","size":5}');
"""


def aller_retour():
    try:
        bin_ = os.path.dirname(S.outil('initdb'))
    except S.Echec as e:
        print('NON FAIT : copie et restauration complètes.', e)
        return False
    grappe = os.path.join(BASE, 'pg')
    prise = tempfile.mkdtemp(prefix='pg-', dir='/tmp')  # chemin court exigé par les sockets
    env = dict(os.environ, PGHOST=prise, PGUSER='postgres', PGPORT='5432', LC_ALL='en_US.UTF-8')
    S.lancer([bin_ + '/initdb', '-D', grappe, '-U', 'postgres', '-A', 'trust', '-E', 'UTF8', '--locale=en_US.UTF-8'], env)
    subprocess.run([bin_ + '/pg_ctl', '-D', grappe, '-o', "-c listen_addresses='' -k " + prise, '-l', os.path.join(BASE, 'pg.log'), '-w', 'start'],
                   env=env, check=True, stdout=subprocess.DEVNULL)
    nuage = {'source': {'inbox/clé/photo 1.jpg': b'photo'}, 'b' * 20: {}}

    def faux_stockage(projet, service, methode, chemin, fichier, mime=None):
        if methode == 'GET':
            with open(fichier, 'wb') as f:
                f.write(nuage[projet][chemin])
        else:
            with open(fichier, 'rb') as f:
                nuage[projet][chemin] = f.read()
    S.stockage = faux_stockage
    S.connexion = lambda projet, service: dict(env, PGDATABASE=projet)
    try:
        with open(os.path.join(ICI, '../supabase/schema.sql'), encoding='utf8') as f:
            schema = re.sub(r'(?m)^create extension.*$', '', f.read())
        for b in ('source', 'b' * 20):
            S.lancer([bin_ + '/createdb', b], env)
            if b == 'source':
                roles = FAUX_SUPABASE
            else:  # les rôles sont communs aux deux bases
                roles = re.sub(r'(?m)^create role.*$', '', FAUX_SUPABASE)
            S.lancer([bin_ + '/psql', '-Xq', '-v', 'ON_ERROR_STOP=1', '-d', b], env, (roles + schema).encode('utf8'))
        S.lancer([bin_ + '/psql', '-Xq', '-v', 'ON_ERROR_STOP=1', '-d', 'source'], env, DONNEES.encode('utf8'))
        S.REEL = 'source'
        m = S.faire_copie()
        verifie('copie faite : ' + S.resume(m), m['lignes']['public.items'] == 301)
        verifie('rien de lisible laissé sur le Mac', not [n for n in os.listdir(S.LOCAL) if n.startswith('travail-')])
        verifie('copie du jour non refaite', S.faire_copie(auto=True) is None)
        dmg, cible = os.path.join(S.DOSSIER, S.copies()[-1]), 'b' * 20
        verifie('code de la base dans la copie', m['code'] is True)
        S.essayer(dmg)
        verifie('essai de restauration sur le Mac : identique', True)
        verifie('essai : rien de laissé sur le Mac', not [n for n in os.listdir(S.LOCAL) if n.startswith('travail-')])
        vrai, S.extraire = S.extraire, lambda f: dict(vrai(f), **({} if f.startswith(S.LOCAL) else {'public.prefs': [{'x': 'autre'}]}))
        refuse('essai : une différence est détectée', lambda: S.essayer(dmg))
        S.extraire = vrai
        with open(os.path.join(S.LOCAL, 'code.txt'), 'w') as f:
            f.write('/ancien/emplacement')
        verifie('dossier déplacé : le code est retrouvé', os.path.isdir(os.path.join(S.lire_code(), 'supabase')))
        S.REEL = cible
        refuse('restauration sur le vrai projet', lambda: S.restaurer(dmg, cible))
        S.REEL = 'source'
        S.restaurer(dmg, cible, essai=True)
        for t in sorted(m['lignes']):
            if t in ('public.push_config', 'public.push_subscriptions', 'public.icloud_accounts'):
                continue
            q = "select md5(coalesce(string_agg(t::text, '|' order by t::text), '')) from %s t" % t
            verifie('identique : ' + t, S.sql(dict(env, PGDATABASE='source'), q) == S.sql(dict(env, PGDATABASE=cible), q))
        d = dict(env, PGDATABASE=cible)
        verifie('photo restaurée', nuage[cible] == nuage['source'])
        verifie('plus de lien avec l’ancien projet', S.sql(d, 'select count(*) from public.push_config where project_url is not null') == '0')
        verifie('essai sans notification ni tâche', S.sql(d, 'select (select count(*) from public.push_subscriptions) + (select count(*) from cron.job)') == '0')
        refuse('destination déjà remplie', lambda: S.restaurer(dmg, cible))
    finally:
        subprocess.run([bin_ + '/pg_ctl', '-D', grappe, '-m', 'immediate', 'stop'], env=env, stdout=subprocess.DEVNULL)
        shutil.rmtree(prise, ignore_errors=True)
    return True


try:
    image()
    tri()
    dossier_ferme()
    refuse('destination égale au vrai projet', lambda: S.restaurer('x', S.REEL))
    complet = aller_retour()
finally:
    shutil.rmtree(BASE, ignore_errors=True)
print('%d vérifications réussies%s.' % (ok, '' if complet else ', essai complet non fait'))

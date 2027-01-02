#!/usr/bin/python3
"""Sauvegarde complète et chiffrée de Brain, et sa restauration. Mac seulement, Python 3.7 ou plus.

  sauvegarde.py acces                       demande les accès, les essaie et les range dans le trousseau
  sauvegarde.py copie [--auto]              fait la copie du jour (--auto : rien si elle existe déjà)
  sauvegarde.py verifier [fichier.dmg]      rouvre une copie (la dernière par défaut) et contrôle chaque fichier
  sauvegarde.py essai [fichier.dmg]         recharge une copie dans une base temporaire du Mac et compare chaque ligne
  sauvegarde.py restaurer fichier.dmg --projet REF [--essai]
                                            recharge une copie dans un AUTRE projet Supabase, neuf et vide
  sauvegarde.py installer | desinstaller    copie automatique chaque jour (launchd)

Une copie est une image disque chiffrée (AES-256) dans iCloud Drive > Sauvegardes Brain. Elle contient :
  base/donnees.sql   toutes les tables de Brain et les comptes (mots de passe hachés compris)
  base/structure.sql la structure, pour référence
  photos/            les fichiers du stockage
  lisible/           éléments et préférences en JSON
  supabase/          schema.sql et la fonction brain
  manifeste.json     nombre de lignes par table, empreinte de chaque fichier

Secrets : seulement dans le trousseau du Mac, jamais dans un fichier, un argument ni une sortie.
  service « brain-sauvegarde »   : comptes « base », « service », « copie »
  service « brain-restauration » : comptes « base », « service » (projet de destination)
"""
import argparse, datetime, getpass, glob, hashlib, json, os, plistlib, re, shutil, subprocess, sys, tempfile, time
from urllib.parse import quote

REEL = 'zqdvtbkjvfzkjqtaffbb'  # le vrai projet : on y lit, on n'y restaure jamais
REGION = 'eu-west-3'
MAISON = os.path.expanduser('~')
DOSSIER = os.path.join(MAISON, 'Library/Mobile Documents/com~apple~CloudDocs/Sauvegardes Brain')
LOCAL = os.path.join(MAISON, 'Library/Application Support/Brain-sauvegarde')
AGENT = 'fr.brain.sauvegarde'
PLIST = os.path.join(MAISON, 'Library/LaunchAgents', AGENT + '.plist')
NOM = re.compile(r'^Brain-(\d{4}-\d{2}-\d{2})\.dmg$')
JOURS, MOIS, ALERTE = 30, 12, 3


class Echec(Exception):
    pass


# --- Outils -----------------------------------------------------------------

def secret(service, compte):
    r = subprocess.run(['/usr/bin/security', 'find-generic-password', '-s', service, '-a', compte, '-w'],
                       stdout=subprocess.PIPE, stderr=subprocess.PIPE, universal_newlines=True)
    valeur = r.stdout.rstrip('\n')
    if r.returncode or not valeur:
        raise Echec('Accès « %s » absent du trousseau (%s).' % (compte, service))
    return valeur


def ranger(service, compte, valeur):
    # « security -i » lit sa commande sur l'entrée : la valeur n'apparaît pas dans la liste des programmes
    commande = 'add-generic-password -U -s %s -a %s -X %s\n' % (service, compte, valeur.encode('ascii').hex())
    lancer(['/usr/bin/security', '-i'], entree=commande.encode('ascii'))
    if secret(service, compte) != valeur:
        raise Echec('Le trousseau n’a pas gardé « %s ».' % compte)


def outil(nom):
    for base in ('/Applications/Postgres.app/Contents/Versions/17/bin', '/usr/local/opt/postgresql@17/bin',
                 '/opt/homebrew/opt/postgresql@17/bin'):
        if os.path.exists(os.path.join(base, nom)):
            return os.path.join(base, nom)
    raise Echec('%s introuvable : installer Postgres.app (PostgreSQL 17).' % nom)


def lancer(cmd, env=None, entree=None, sortie=None):
    r = subprocess.run(cmd, env=env, input=entree, stdout=sortie or subprocess.PIPE, stderr=subprocess.PIPE)
    if r.returncode:
        raise Echec('%s : %s' % (os.path.basename(cmd[0]), r.stderr.decode('utf8', 'replace').strip()[-600:]))
    return r.stdout


def connexion(projet, service):
    """Variables d'environnement de psql et pg_dump. Connexion directe (IPv6), sinon par le relais de Supabase."""
    commun = dict(os.environ, PGPASSWORD=secret(service, 'base'), PGDATABASE='postgres', PGPORT='5432',
                  PGSSLMODE='require', PGCONNECT_TIMEOUT='15')
    essais = [('db.%s.supabase.co' % projet, 'postgres')]
    essais += [('aws-%d-%s.pooler.supabase.com' % (n, REGION), 'postgres.' + projet) for n in (1, 0)]
    for hote, compte in essais:
        env = dict(commun, PGHOST=hote, PGUSER=compte)
        try:
            lancer([outil('psql'), '-XAtc', 'select 1'], env)
            return env
        except Echec as e:
            erreur = e
    raise Echec('Connexion à la base impossible. %s' % erreur)


def sql(env, requete):
    return lancer([outil('psql'), '-XAt', '-v', 'ON_ERROR_STOP=1', '-c', requete], env).decode('utf8').strip()


def stockage(projet, service, methode, chemin, fichier, mime=None):
    """Lit ou envoie un fichier du stockage. La clé passe par l'entrée de curl, pas par ses arguments."""
    cle = secret(service, 'service')
    conf = ['url = "https://%s.supabase.co/storage/v1/object/captures/%s"' % (projet, quote(chemin)),
            'header = "apikey: %s"' % cle]
    if cle.startswith('eyJ'):
        conf.append('header = "Authorization: Bearer %s"' % cle)
    cmd = ['/usr/bin/curl', '-sS', '--fail', '--retry', '3', '--max-time', '120', '-K', '-']
    if methode == 'GET':
        cmd += ['-o', fichier]
    else:
        conf += ['header = "Content-Type: %s"' % (mime or 'application/octet-stream'), 'header = "x-upsert: true"']
        cmd += ['-X', 'POST', '--data-binary', '@' + fichier, '-o', '/dev/null']
    lancer(cmd, entree='\n'.join(conf).encode('utf8'))


def empreinte(chemin):
    h = hashlib.sha256()
    with open(chemin, 'rb') as f:
        for bloc in iter(lambda: f.read(1 << 20), b''):
            h.update(bloc)
    return h.hexdigest()


def fichiers(racine):
    for dossier, _, noms in os.walk(racine):
        for n in noms:
            chemin = os.path.relpath(os.path.join(dossier, n), racine)
            if not chemin.startswith('.') and n != 'manifeste.json':
                yield chemin


def lignes(chemin):
    """Nombre de lignes de chaque table, compté dans le fichier sauvegardé lui-même."""
    compte, table = {}, None
    with open(chemin, encoding='utf8', newline='\n') as f:
        for l in f:
            if table is None:
                m = re.match(r'COPY ([\w."]+) \(.*FROM stdin;$', l)
                if m:
                    table = m.group(1)
                    compte[table] = 0
            elif l == '\\.\n':
                table = None
            else:
                compte[table] += 1
    if table is not None:
        raise Echec('Copie de la base incomplète.')
    return compte


def prevenir(texte):
    subprocess.run(['/usr/bin/osascript', '-e', 'on run a', '-e',
                    'display notification (item 1 of a) with title "Sauvegarde de Brain"', '-e', 'end run', texte],
                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


# --- Image chiffrée ---------------------------------------------------------

def chiffrer(source, image, passe):
    lancer(['/usr/bin/hdiutil', 'create', '-quiet', '-encryption', 'AES-256', '-stdinpass', '-format', 'UDZO',
            '-fs', 'HFS+', '-volname', 'Sauvegarde Brain', '-srcfolder', source, image], entree=passe.encode('utf8'))


class Ouverte:
    """Image montée en lecture seule, le temps d'un « with »."""
    def __init__(self, image, passe):
        self.image, self.passe = image, passe

    def __enter__(self):
        self.point = tempfile.mkdtemp(prefix='brain-')
        try:
            lancer(['/usr/bin/hdiutil', 'attach', '-quiet', '-stdinpass', '-readonly', '-nobrowse', '-noautoopen',
                    '-mountpoint', self.point, self.image], entree=self.passe.encode('utf8'))
        except Echec:
            os.rmdir(self.point)
            raise
        return self.point

    def __exit__(self, *_):
        for essai in range(5):
            if not subprocess.run(['/usr/bin/hdiutil', 'detach', '-quiet', self.point] + (['-force'] if essai > 2 else [])).returncode:
                break
            time.sleep(1)
        if os.path.isdir(self.point) and not os.path.ismount(self.point):
            os.rmdir(self.point)


def controler(racine):
    with open(os.path.join(racine, 'manifeste.json'), encoding='utf8') as f:
        m = json.load(f)
    presents = set(fichiers(racine))
    if presents != set(m['fichiers']):
        raise Echec('Des fichiers manquent ou sont en trop dans la copie.')
    for chemin, attendu in m['fichiers'].items():
        if empreinte(os.path.join(racine, chemin)) != attendu:
            raise Echec('Fichier abîmé dans la copie : ' + chemin)
    if lignes(os.path.join(racine, 'base/donnees.sql')) != m['lignes']:
        raise Echec('Le nombre de lignes ne correspond pas.')
    return m


def extraire(chemin):
    """Contenu d'une copie de base : { table : [ { colonne : valeur } ] }, triable et comparable."""
    tables, rangs, cols = {}, None, None
    with open(chemin, encoding='utf8', newline='\n') as f:
        for l in f:
            if rangs is None:
                m = re.match(r'COPY ([\w."]+) \((.*)\) FROM stdin;$', l)
                if m:
                    cols, rangs = m.group(2).split(', '), tables.setdefault(m.group(1), [])
            elif l == '\\.\n':
                rangs = None
            else:
                rangs.append(dict(zip(cols, l.rstrip('\n').split('\t'))))
    return tables


# --- Copie ------------------------------------------------------------------

def copies():
    """Copies présentes. Lancé par le Mac seul, macOS interdit de lister iCloud Drive et de toucher aux fichiers d'une autre
    app : la liste est aussi tenue dans copies.txt. Plutôt cela qu'un accès à tout le disque."""
    noms, liste = set(), os.path.join(LOCAL, 'copies.txt')
    if os.path.exists(liste):
        with open(liste, encoding='utf8') as f:
            noms.update(f.read().split('\n'))
    try:
        noms.update(os.listdir(DOSSIER))
    except OSError:
        pass
    return sorted(n for n in noms if NOM.match(n) and os.path.exists(os.path.join(DOSSIER, n)))


def noter(*ajouts):
    os.makedirs(LOCAL, mode=0o700, exist_ok=True)
    noms = sorted(set(copies()) | set(ajouts))
    with open(os.path.join(LOCAL, 'copies.txt'), 'w', encoding='utf8') as f:
        f.write('\n'.join(noms))


def a_garder(noms):
    """Les 30 dernières copies, et la première de chacun des 12 derniers mois."""
    noms = sorted(noms)
    mois = {}
    for n in noms:
        mois.setdefault(n[6:13], n)
    return set(noms[-JOURS:]) | {mois[m] for m in sorted(mois)[-MOIS:]}


def remplir(racine, projet, service, code):
    env = dict(connexion(projet, service), PGTZ='UTC')
    for d in ('base', 'photos', 'lisible'):
        os.makedirs(os.path.join(racine, d))
    donnees = os.path.join(racine, 'base/donnees.sql')
    lancer([outil('pg_dump'), '--data-only', '--no-owner', '--no-privileges', '-t', 'public.*', '-t', 'auth.users',
            '-t', 'auth.identities', '-f', donnees], env)
    lancer([outil('pg_dump'), '--schema-only', '--no-owner', '--schema=public', '-f', os.path.join(racine, 'base/structure.sql')], env)
    compte = lignes(donnees)
    if not compte.get('public.items') or not compte.get('auth.users'):
        raise Echec('La base a répondu sans éléments ou sans comptes : copie refusée.')
    for table in ('items', 'prefs'):
        with open(os.path.join(racine, 'lisible', table + '.json'), 'w', encoding='utf8') as f:
            f.write(sql(env, "select coalesce(jsonb_pretty(jsonb_agg(to_jsonb(t))), '[]') from public.%s t" % table))
    objets = json.loads(sql(env, "select coalesce(json_agg(json_build_object('nom', name, 'mime', metadata->>'mimetype', "
                                 "'taille', (metadata->>'size')::bigint) order by name), '[]') from storage.objects where bucket_id = 'captures'"))
    for i, o in enumerate(objets):
        o['fichier'] = 'photos/%04d%s' % (i, os.path.splitext(o['nom'])[1][:8])  # le vrai nom est dans le manifeste
        cible = os.path.join(racine, o['fichier'])
        stockage(projet, service, 'GET', o['nom'], cible)
        if o['taille'] is not None and os.path.getsize(cible) != o['taille']:
            raise Echec('Photo incomplète.')
    if code:
        shutil.copytree(os.path.join(code, 'supabase'), os.path.join(racine, 'supabase'), ignore=shutil.ignore_patterns('.*'))
    shutil.copy(os.path.abspath(__file__), os.path.join(racine, 'sauvegarde.py'))
    manifeste = {'date': datetime.datetime.now().isoformat(timespec='seconds'), 'projet': projet, 'code': bool(code), 'lignes': compte,
                 'photos': objets, 'fichiers': {c: empreinte(os.path.join(racine, c)) for c in sorted(fichiers(racine))}}
    with open(os.path.join(racine, 'manifeste.json'), 'w', encoding='utf8') as f:
        json.dump(manifeste, f, ensure_ascii=False, indent=1)
    return manifeste


def faire_copie(auto=False):
    nom = 'Brain-%s.dmg' % datetime.date.today().isoformat()
    final = os.path.join(DOSSIER, nom)
    if auto and os.path.exists(final):
        return None
    passe = secret('brain-sauvegarde', 'copie')
    os.makedirs(LOCAL, mode=0o700, exist_ok=True)
    for reste in glob.glob(os.path.join(LOCAL, 'travail-*')):  # copie interrompue
        shutil.rmtree(reste, ignore_errors=True)
    travail = tempfile.mkdtemp(prefix='travail-', dir=LOCAL)
    try:
        racine, image = os.path.join(travail, 'copie'), os.path.join(travail, nom)
        os.mkdir(racine)
        m = remplir(racine, REEL, 'brain-sauvegarde', lire_code())
        chiffrer(racine, image, passe)
        with Ouverte(image, passe) as point:
            controler(point)
        os.makedirs(DOSSIER, exist_ok=True)
        try:
            shutil.copyfile(image, final + '.part')
            if empreinte(final + '.part') != empreinte(image):
                raise Echec('Écriture dans iCloud Drive incomplète.')
            os.replace(final + '.part', final)
        except (Echec, OSError):
            if os.path.exists(final + '.part'):
                os.remove(final + '.part')
            raise
        noter(nom)
    finally:
        shutil.rmtree(travail, ignore_errors=True)
    garder = a_garder(copies())
    for n in copies():
        if n not in garder:
            try:
                os.remove(os.path.join(DOSSIER, n))
            except PermissionError:  # copie faite à la main, par une autre app : gardée
                pass
    noter()
    return m


def lire_code():
    """Dossier du code de l'app : celui du script, ou celui noté à l'installation. None s'il a été déplacé depuis."""
    lieux = [os.path.dirname(os.path.dirname(os.path.abspath(__file__)))]
    note = os.path.join(LOCAL, 'code.txt')
    if os.path.exists(note):
        with open(note, encoding='utf8') as f:
            lieux.append(f.read().strip())
    return next((d for d in lieux if os.path.exists(os.path.join(d, 'supabase/schema.sql'))), None)


def age():
    """Jours depuis la dernière copie, None s'il n'y en a aucune."""
    noms = copies()
    if not noms:
        return None
    return (datetime.date.today() - datetime.datetime.strptime(noms[-1][6:16], '%Y-%m-%d').date()).days


# --- Accès ------------------------------------------------------------------

def demander(question):
    while True:
        valeur = getpass.getpass(question + ' : ').strip()
        if valeur and all(33 <= ord(c) < 127 for c in valeur):
            return valeur
        print('  Vide, ou avec un espace ou un accent : recommence.')


def etape(service, compte, question, essai, nom):
    try:
        essai()
        print('%s\n  Déjà enregistré, %s : réussie.\n' % (question, nom.lower()))
        return
    except Echec:
        pass
    while True:
        ranger(service, compte, demander(question))
        try:
            essai()
            print('  %s : réussie.\n' % nom)
            return
        except Echec as e:
            print('  Refusé : %s\n  Recommence, ou Ctrl+C pour arrêter.' % e)


def acces():
    service = 'brain-sauvegarde'
    print('Rien ne s’affiche pendant la saisie, c’est normal. Colle avec Cmd+V, puis Entrée.\n')
    # un accès déjà enregistré qui marche encore n'est pas redemandé ; un accès refusé l'est jusqu'à ce qu'il marche
    etape(service, 'base', '1/3  Mot de passe de la base Supabase', lambda: connexion(REEL, service), 'Connexion à la base')
    env = connexion(REEL, service)
    photo = sql(env, "select name from storage.objects where bucket_id = 'captures' limit 1")

    def lire_photo():
        if not secret(service, 'service').startswith('sb_secret_'):
            raise Echec('ce n’est pas la clé secrète. Elle commence par sb_secret_ (pas sb_publishable_).')
        if photo:
            with tempfile.TemporaryDirectory() as d:
                stockage(REEL, service, 'GET', photo, os.path.join(d, 'photo'))
    etape(service, 'service', '2/3  Clé secrète Supabase (commence par sb_secret_)', lire_photo, 'Lecture des photos')
    try:
        secret(service, 'copie')
        print('3/3  Mot de passe de sauvegarde : déjà enregistré, gardé tel quel.')
        return
    except Echec:
        pass
    while True:
        passe = demander('3/3  Mot de passe de sauvegarde (12 caractères ou plus)')
        if len(passe) < 12:
            print('  Trop court : recommence.')
        elif passe != demander('     Le même, une seconde fois'):
            print('  Les deux saisies diffèrent : recommence.')
        else:
            break
    ranger(service, 'copie', passe)


# --- Essai de restauration sur le Mac ---------------------------------------

# Ce que schema.sql attend de Supabase, réduit au minimum
FAUX_SUPABASE = """
create role anon; create role authenticated; create role service_role;
create schema auth; create schema storage; create schema cron; create schema net; create schema extensions;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('essai.uid', true), '')::uuid $$;
create function auth.role() returns text language sql stable as $$ select 'authenticated' $$;
create function auth.jwt() returns jsonb language sql stable as $$ select '{}'::jsonb $$;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid default gen_random_uuid(), bucket_id text, name text, metadata jsonb);
create function storage.foldername(name text) returns text[] language sql immutable as $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
create table cron.job (jobname text, schedule text, command text);
create function cron.schedule(a text, b text, c text) returns bigint language sql as $$ insert into cron.job values (a, b, c); select 1::bigint $$;
create function cron.unschedule(a text) returns boolean language sql as $$ delete from cron.job where jobname = a; select true $$;
create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds int default 1000) returns bigint language sql as $$ select 1::bigint $$;
"""


def essayer(image):
    """Recharge une copie dans une base PostgreSQL temporaire, sans réseau, puis compare chaque ligne à la copie."""
    os.makedirs(LOCAL, mode=0o700, exist_ok=True)
    travail = tempfile.mkdtemp(prefix='travail-', dir=LOCAL)
    prise = tempfile.mkdtemp(prefix='pg-', dir='/tmp')  # chemin court exigé par les sockets, lisible par ce compte seul
    grappe, relu = os.path.join(travail, 'pg'), os.path.join(travail, 'relu.sql')
    env = {k: v for k, v in os.environ.items() if not k.startswith('PG')}
    env.update(PGHOST=prise, PGUSER='postgres', PGPORT='5432', PGDATABASE='postgres', PGTZ='UTC', LC_ALL='en_US.UTF-8')
    try:
        with Ouverte(image, secret('brain-sauvegarde', 'copie')) as racine:
            m = controler(racine)
            donnees = os.path.join(racine, 'base/donnees.sql')
            with open(os.path.join(racine, 'supabase/schema.sql'), encoding='utf8') as f:
                schema = re.sub(r'(?m)^create extension.*$', '', f.read())
            comptes = ''
            with open(donnees, encoding='utf8', newline='\n') as f:
                for table, cols in re.findall(r'(?m)^COPY (auth\.\w+) \((.*)\) FROM stdin;$', f.read()):
                    types = ['%s %s' % (c, 'uuid' if c == 'id' else 'timestamptz' if c.endswith('_at') else 'jsonb' if c.endswith('_data') else 'text')
                             for c in cols.split(', ')]
                    comptes += 'create table %s (%s, primary key (id));\n' % (table, ', '.join(types))
            lancer([outil('initdb'), '-D', grappe, '-U', 'postgres', '-A', 'trust', '-E', 'UTF8', '--locale=en_US.UTF-8'], env)
            lancer([outil('pg_ctl'), '-D', grappe, '-o', "-c listen_addresses='' -k " + prise, '-l', os.path.join(travail, 'journal'), '-w', 'start'],
                   env, sortie=subprocess.DEVNULL)
            psql = [outil('psql'), '-Xq', '-v', 'ON_ERROR_STOP=1']
            lancer(psql, env, (FAUX_SUPABASE + comptes + schema).encode('utf8'), subprocess.DEVNULL)
            lancer(psql + ['--single-transaction', '-c', 'truncate %s' % ', '.join(t for t in m['lignes'] if t.startswith('public.')),
                           '-c', 'set session_replication_role = replica', '-f', donnees], env, sortie=subprocess.DEVNULL)
            lancer([outil('pg_dump'), '--data-only', '--no-owner', '-f', relu] + [x for t in m['lignes'] for x in ('-t', t)], env)
            avant, apres = extraire(donnees), extraire(relu)
            for t in avant:
                cle = lambda r: sorted(r.items())
                # une colonne que schema.sql ajoute à une ancienne copie n'est pas un écart
                cols = set(avant[t][0]) if avant[t] else set()
                relues = [{c: v for c, v in r.items() if c in cols} for r in apres.get(t, [])]
                if sorted(avant[t], key=cle) != sorted(relues, key=cle):
                    raise Echec('Écart après restauration dans ' + t)
    finally:
        if os.path.exists(grappe):
            subprocess.run([outil('pg_ctl'), '-D', grappe, '-m', 'immediate', 'stop'], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        shutil.rmtree(prise, ignore_errors=True)
        shutil.rmtree(travail, ignore_errors=True)
    return m


# --- Restauration -----------------------------------------------------------

def restaurer(image, projet, essai=False, service='brain-restauration'):
    if not re.match(r'^[a-z]{20}$', projet) or projet == REEL:
        raise Echec('Refusé : la destination doit être un autre projet que le vrai Brain.')
    with Ouverte(image, secret('brain-sauvegarde', 'copie')) as racine:
        m = controler(racine)
        env = connexion(projet, service)
        if sql(env, "select to_regclass('public.items') is not null") != 't':
            raise Echec('Destination sans structure : coller d’abord supabase/schema.sql dans son SQL Editor.')
        if sql(env, 'select (select count(*) from public.items) + (select count(*) from auth.users)') != '0':
            raise Echec('Refusé : la destination contient déjà des données.')
        tables = [t for t in m['lignes'] if t.startswith('public.')]
        # Le projet restauré ne doit jamais appeler la fonction de l'ancien : adresse vidée, l'app la redonne.
        # Le mot de passe iCloud était chiffré avec une clé de l'ancien projet : à reconnecter.
        fin = ["update public.push_config set project_url = null",
               "update public.icloud_accounts set error = 'À reconnecter après la restauration'"]
        if essai:  # aucune notification ni purge depuis un projet d'essai
            fin += ['delete from public.push_subscriptions', "select cron.unschedule(jobname) from cron.job where jobname like 'brain-%'"]
        cmd = [outil('psql'), '-X', '-q', '-v', 'ON_ERROR_STOP=1', '--single-transaction',
               '-c', 'truncate %s' % ', '.join(tables), '-c', 'set session_replication_role = replica',
               '-f', os.path.join(racine, 'base/donnees.sql')]
        for t in sorted(m['lignes']):  # contrôle dans la transaction : un écart annule tout
            cmd += ['-c', "do $$ begin if (select count(*) from %s) <> %d then raise exception 'écart dans %s'; end if; end $$" % (t, m['lignes'][t], t)]
        for f in fin:
            cmd += ['-c', f]
        lancer(cmd, env, sortie=subprocess.DEVNULL)
        for o in m['photos']:
            stockage(projet, service, 'POST', o['nom'], os.path.join(racine, o['fichier']), o['mime'])
        retour = tempfile.mkdtemp(prefix='brain-photos-')
        try:
            for o in m['photos']:
                relu = os.path.join(retour, 'photo')
                stockage(projet, service, 'GET', o['nom'], relu)
                if empreinte(relu) != m['fichiers'][o['fichier']]:
                    raise Echec('Une photo restaurée diffère de la copie.')
        finally:
            shutil.rmtree(retour, ignore_errors=True)
    return m


# --- Copie automatique ------------------------------------------------------

def installer():
    for compte in ('base', 'service', 'copie'):
        secret('brain-sauvegarde', compte)
    os.makedirs(LOCAL, mode=0o700, exist_ok=True)
    code = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    with open(os.path.join(LOCAL, 'code.txt'), 'w', encoding='utf8') as f:
        f.write(code)
    noter()
    script = os.path.join(LOCAL, 'sauvegarde.py')  # copie à part : changer de branche ne l'arrête pas
    shutil.copy(os.path.abspath(__file__), script)
    journal = os.path.join(LOCAL, 'journal.txt')
    os.makedirs(os.path.dirname(PLIST), exist_ok=True)
    with open(PLIST, 'wb') as f:
        plistlib.dump({'Label': AGENT, 'ProgramArguments': ['/usr/bin/python3', script, 'copie', '--auto'],
                       'RunAtLoad': True, 'StartInterval': 3600, 'ProcessType': 'Background',
                       'StandardOutPath': journal, 'StandardErrorPath': journal}, f)
    domaine = 'gui/%d' % os.getuid()
    subprocess.run(['/bin/launchctl', 'bootout', domaine + '/' + AGENT], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    lancer(['/bin/launchctl', 'bootstrap', domaine, PLIST])


def desinstaller():
    subprocess.run(['/bin/launchctl', 'bootout', 'gui/%d/%s' % (os.getuid(), AGENT)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    if os.path.exists(PLIST):
        os.remove(PLIST)


def resume(m):
    texte = '%d éléments, %d comptes, %d photos' % (m['lignes']['public.items'], m['lignes']['auth.users'], len(m['photos']))
    return texte if m.get('code', True) else texte + '. Attention : sans le code de la base, dossier de l’app introuvable'


def main():
    p = argparse.ArgumentParser(description='Sauvegarde de Brain')
    s = p.add_subparsers(dest='action')
    s.add_parser('acces')
    s.add_parser('copie').add_argument('--auto', action='store_true')
    s.add_parser('verifier').add_argument('image', nargs='?')
    s.add_parser('essai').add_argument('image', nargs='?')
    r = s.add_parser('restaurer')
    r.add_argument('image')
    r.add_argument('--projet', required=True)
    r.add_argument('--essai', action='store_true')
    s.add_parser('installer')
    s.add_parser('desinstaller')
    a = p.parse_args()
    quand = datetime.datetime.now().strftime('%Y-%m-%d %H:%M')
    try:
        if a.action == 'acces':
            acces()
            print('\nLes trois accès sont enregistrés. Tu peux le dire à Claude.')
        elif a.action == 'copie':
            m = faire_copie(a.auto)
            if m:
                print(quand, 'Copie faite et contrôlée :', resume(m))
        elif a.action in ('verifier', 'essai'):
            image = a.image or (copies() and os.path.join(DOSSIER, copies()[-1]))
            if not image:
                raise Echec('Aucune copie.')
            if a.action == 'essai':
                print('Restauration essayée sur ce Mac, chaque ligne est identique :', resume(essayer(image)))
                return
            with Ouverte(image, secret('brain-sauvegarde', 'copie')) as point:
                m = controler(point)
            print('Copie lisible et complète, du %s : %s' % (m['date'], resume(m)))
        elif a.action == 'restaurer':
            print('Restauration contrôlée :', resume(restaurer(a.image, a.projet, a.essai)))
        elif a.action == 'installer':
            installer()
            print('Copie automatique installée.')
        elif a.action == 'desinstaller':
            desinstaller()
            print('Copie automatique retirée. Les copies déjà faites restent.')
        else:
            p.print_help()
    except KeyboardInterrupt:
        sys.exit('\nArrêté. Ce qui est déjà enregistré est gardé.')
    except (Echec, OSError) as e:
        print(quand, 'Échec :', e, file=sys.stderr)
        if a.action == 'copie' and a.auto:
            jours, marque = age(), os.path.join(LOCAL, 'alerte-%s' % quand[:10])
            if (jours is None or jours >= ALERTE) and not os.path.exists(marque):  # une alerte par jour
                os.makedirs(LOCAL, mode=0o700, exist_ok=True)
                for ancienne in glob.glob(os.path.join(LOCAL, 'alerte-*')):
                    os.remove(ancienne)
                open(marque, 'w').close()
                prevenir('Aucune copie.' if jours is None else 'Aucune copie réussie depuis %d jours.' % jours)
        sys.exit(1)


if __name__ == '__main__':
    main()

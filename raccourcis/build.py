"""Fabrique les raccourcis iOS prêts à installer (dossier raccourcis/).

Usage (sur un Mac) : python3 raccourcis/build.py [nom…]
Écrit les fichiers non signés dans raccourcis/src/, puis les signe avec `shortcuts sign`
dans raccourcis/. Le jeton de capture n'est jamais dans les fichiers : l'iPhone le demande
à l'installation (question d'import).
"""
import os, plistlib, re, subprocess, sys, uuid

HERE = os.path.dirname(os.path.abspath(__file__))
with open(os.path.join(HERE, '..', 'config.js'), encoding='utf8') as f:
    _config = f.read()
URL = re.search(r"url:\s*'([^']+)'", _config).group(1)
KEY = re.search(r"key:\s*'([^']+)'", _config).group(1)
OBJ = '￼'  # emplacement d'une variable dans un texte


def uid():
    return str(uuid.uuid4()).upper()


def out(action_uuid, name):
    return {'Type': 'ActionOutput', 'OutputUUID': action_uuid, 'OutputName': name}


INPUT = {'Type': 'ExtensionInput'}


def text(*parts):
    """Texte avec variables : text('inbox/', out(...), '.jpg')."""
    s, att = '', {}
    for p in parts:
        if isinstance(p, str):
            s += p
        else:
            att[f'{{{len(s)}, 1}}'] = p
            s += OBJ
    return {'Value': {'string': s, 'attachmentsByRange': att}, 'WFSerializationType': 'WFTextTokenString'}


def var(v):
    return {'Value': v, 'WFSerializationType': 'WFTextTokenAttachment'}


def dictionary(pairs):
    return {'Value': {'WFDictionaryFieldValueItems': [
        {'WFItemType': 0, 'WFKey': text(k), 'WFValue': v if isinstance(v, dict) and 'Value' in v else text(v)}
        for k, v in pairs]}, 'WFSerializationType': 'WFDictionaryFieldValue'}


def act(ident, **params):
    return {'WFWorkflowActionIdentifier': 'is.workflow.actions.' + ident, 'WFWorkflowActionParameters': params}


def token_action(u):
    return act('gettext', UUID=u, WFTextActionText='', CustomOutputName='Jeton')


def token_question():
    return [{'ActionIndex': 0, 'Category': 'Parameter', 'ParameterKey': 'WFTextActionText', 'DefaultValue': '',
             'Text': 'Colle ta clé d’accès : Brain l’a copiée quand tu as touché Installer. Sinon : Réglages > iPhone > Clés d’accès.'}]


def rpc_call(fn, token_uuid, fields, **extra):
    return act('downloadurl', WFURL=URL + '/rest/v1/rpc/' + fn, WFHTTPMethod='POST', ShowHeaders=True,
               WFHTTPHeaders=dictionary([('apikey', KEY)]), WFHTTPBodyType='JSON',
               WFJSONValues=dictionary([('p_token', text(out(token_uuid, 'Jeton')))] + fields), **extra)


def repeat_item(prop, date_format=None):
    """Propriété de l'élément de la boucle « Répéter avec chaque », date éventuellement formatée."""
    agg = [{'Type': 'WFPropertyVariableAggrandizement', 'PropertyName': prop}]
    if date_format:
        agg.append({'Type': 'WFDateFormatVariableAggrandizement', 'WFDateFormatStyle': 'Custom', 'WFDateFormat': date_format})
    return {'Type': 'Variable', 'VariableName': 'Repeat Item', 'Aggrandizements': agg}


def workflow(actions, inputs, types, no_input=None, questions=(), glyph=59511, color=4282601983):
    w = {
        'WFWorkflowActions': actions,
        'WFWorkflowClientVersion': '2302.0.4',
        'WFWorkflowMinimumClientVersion': 900,
        'WFWorkflowMinimumClientVersionString': '900',
        'WFWorkflowIcon': {'WFWorkflowIconStartColor': color, 'WFWorkflowIconGlyphNumber': glyph},
        'WFWorkflowImportQuestions': list(questions),
        'WFWorkflowInputContentItemClasses': inputs,
        'WFWorkflowOutputContentItemClasses': [],
        'WFWorkflowTypes': types,
        'WFWorkflowHasShortcutInputVariables': True,
        'WFQuickActionSurfaces': [],
    }
    if no_input:
        w['WFWorkflowNoInputBehavior'] = no_input
    return w


# Confirmation : une vibration (une notification resterait dans le centre de notifications).
VIBRATE = act('vibrate')


# ---------- Capture : garder d'abord, envoyer ensuite ----------
# Raccourcis ne sait pas rattraper une erreur : sans réseau, « Obtenir le contenu de l'URL » arrête le
# raccourci. Chaque capture est donc d'abord écrite dans un fichier (dossier « Brain en attente » de
# Raccourcis), puis tout ce qui attend est envoyé, et un fichier n'est effacé que si le serveur a répondu
# par l'identifiant du nouvel élément. Les deux raccourcis partagent le dossier. La clé n'y est pas écrite.
# Limite connue : si le serveur reçoit la capture mais que sa réponse se perd, elle est envoyée deux fois.
PENDING = 'Brain en attente'
UUID_PATTERN = r'^\s*"?[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}"?\s*$'


def cond(group, mode, **params):
    """Si (mode 0), Sinon (1), Fin (2)."""
    return act('conditional', GroupingIdentifier=group, WFControlFlowMode=mode, **params)


def has_value(v):
    return {'WFCondition': 100, 'WFInput': {'Type': 'Variable', 'Variable': var(v)}}


# Dossier Raccourcis d'iCloud Drive. Sur l'iPhone, « Enregistrer le fichier » sans dossier s'arrête
# (« Please choose a value for each parameter ») ; le Mac, lui, prend ce dossier par défaut.
SHORTCUTS_FOLDER = {'displayName': 'Shortcuts', 'filename': 'Documents',
                    'fileLocation': {'WFFileLocationType': 'Shortcuts', 'relativeSubpath': '',
                                     'appContainerBundleIdentifier': 'com.apple.shortcuts'}}


def save_file(path, value):
    return act('documentpicker.save', WFInput=var(value), WFAskWhereToSave=False, WFSaveFileOverwrite=True,
               WFFolder=SHORTCUTS_FOLDER, WFFileDestinationPath=path)


def get_file(u, path):
    return act('documentpicker.open', UUID=u, WFShowFilePicker=False, WFGetFilePath=path,
               WFFile=SHORTCUTS_FOLDER, WFFileErrorIfNotFound=False)


def stamp_actions(u):
    """Nom unique de la capture : date et heure à la milliseconde."""
    now = uid()
    return [act('date', UUID=now, WFDateActionMode='Current Date'),
            act('format.date', UUID=u, WFDateFormatStyle='Custom', WFDateFormat='yyyyMMdd-HHmmss-SSS',
                WFDate=text(out(now, 'Date')))]


def keep(stamp, body='', url='', photo='non'):
    d = uid()
    return [act('dictionary', UUID=d, WFItems=dictionary([('text', body), ('url', url), ('photo', photo)])),
            save_file(text(PENDING + '/', out(stamp, 'Formatted Date'), '.json'), out(d, 'Dictionary'))]


def is_photo(v):
    """« Photo : oui ». Une valeur vide compterait comme « a une valeur », d'où le oui / non."""
    return {'WFCondition': 4, 'WFConditionalActionString': 'oui', 'WFInput': {'Type': 'Variable', 'Variable': var(v)}}


def send_pending(tok):
    """Envoie tout ce qui attend sur l'iPhone, photos comprises."""
    folder, files, rep, only, data, body, url, photo = (uid() for _ in range(8))
    upload, jpg, up, upok, ready, send, pathif, pic, sent, ok, done, clean, old = (uid() for _ in range(13))
    result, phototxt = uid(), uid()
    item = {'Type': 'Variable', 'VariableName': 'Repeat Item'}
    name = repeat_item('Name')

    def value(u, key, label):
        return act('getvalueforkey', UUID=u, CustomOutputName=label, WFInput=var(out(data, 'Dictionary')),
                   WFDictionaryKey=key)

    def failed(u):
        return act('notification', WFNotificationActionSound=False,
                   WFNotificationActionBody=text('Gardée sur l’iPhone, pas envoyée : ', out(u, 'Contents of URL')))

    def delete(v):
        # Sans « Confirmer avant de supprimer » coupé, l'iPhone demande à chaque capture.
        return act('file.delete', WFInput=var(v), WFDeleteFileConfirmDeletion=False, WFDeleteImmediatelyDelete=True)

    return [
        get_file(folder, PENDING),
        act('file.getfoldercontents', UUID=files, WFFolder=var(out(folder, 'File'))),
        act('repeat.each', GroupingIdentifier=rep, WFControlFlowMode=0, WFInput=var(out(files, 'Contents of Folder'))),
        cond(only, 0, WFCondition=4, WFConditionalActionString='json',
             WFInput={'Type': 'Variable', 'Variable': var(repeat_item('File Extension'))}),
        act('detect.dictionary', UUID=data, WFInput=var(item)),
        value(body, 'text', 'Texte'), value(url, 'url', 'Lien'), value(photo, 'photo', 'Photo'),
        # Sur l'iPhone, « Si … est » ne compare que du texte : une valeur de dictionnaire laisse la
        # condition vide (« Please choose a value for each parameter »). On la passe donc en texte.
        act('gettext', UUID=phototxt, WFTextActionText=text(out(photo, 'Photo'))),
        # Photo : le fichier part d'abord ; « Duplicate » veut dire qu'il était déjà parti.
        cond(upload, 0, **is_photo(out(phototxt, 'Text'))),
        get_file(jpg, text(PENDING + '/', name, '.jpg')),
        act('downloadurl', UUID=up, WFURL=text(URL + '/storage/v1/object/captures/inbox/', out(tok, 'Jeton'), '/', name, '.jpg'),
            WFHTTPMethod='POST', ShowHeaders=True,
            WFHTTPHeaders=dictionary([('apikey', KEY), ('Content-Type', 'image/jpeg')]),
            WFHTTPBodyType='File', WFRequestVariable=var(out(jpg, 'File'))),
        act('text.match', UUID=upok, WFMatchTextPattern=r'captures\\?/inbox|Duplicate', text=text(out(up, 'Contents of URL'))),
        cond(upload, 1),
        act('gettext', WFTextActionText='ok'),
        cond(upload, 2, UUID=ready),
        cond(send, 0, **has_value(out(ready, 'If Result'))),
        cond(pathif, 0, **is_photo(out(phototxt, 'Text'))),
        act('gettext', WFTextActionText=text('inbox/', out(tok, 'Jeton'), '/', name, '.jpg')),
        cond(pathif, 1),
        act('gettext', WFTextActionText=''),
        cond(pathif, 2, UUID=pic),
        rpc_call('capture', tok, [('p_text', text(out(body, 'Texte'))), ('p_url', text(out(url, 'Lien'))),
                                  ('p_image_path', text(out(pic, 'If Result')))], UUID=sent),
        act('text.match', UUID=ok, WFMatchTextPattern=UUID_PATTERN, WFMatchTextCaseSensitive=False,
            text=text(out(sent, 'Contents of URL'))),
        cond(done, 0, **has_value(out(ok, 'Matches'))),
        cond(clean, 0, **is_photo(out(phototxt, 'Text'))),
        get_file(old, text(PENDING + '/', name, '.jpg')),
        delete(out(old, 'File')),
        cond(clean, 2),
        delete(item),
        cond(done, 1),
        failed(sent),
        cond(done, 2, UUID=result),
        cond(send, 1),
        failed(up),
        cond(send, 2),
        cond(only, 2),
        act('repeat.each', GroupingIdentifier=rep, WFControlFlowMode=2),
    ]


# ---------- Capturer : texte, dictée, liens ----------
tok, match, grp, note, stamp = uid(), uid(), uid(), uid(), uid()
capturer = workflow(
    [token_action(tok)] + stamp_actions(stamp) + [
     # Un lien seul : il est gardé tout de suite, puis on demande un titre ou une note.
     act('text.match', UUID=match, WFMatchTextPattern=r'^\s*https?://\S+\s*$', WFMatchTextCaseSensitive=False,
         text=text(INPUT)),
     cond(grp, 0, **has_value(out(match, 'Matches')))]
    + keep(stamp, url=text(INPUT))
    + [act('ask', UUID=note, WFAskActionPrompt='Titre ou note ? (facultatif)', WFInputType='Text',
           WFAskActionDefaultAnswer='', WFAllowsMultilineText=True)]
    + keep(stamp, url=text(INPUT), body=text(out(note, 'Provided Input')))
    + [cond(grp, 1)]
    + keep(stamp, body=text(INPUT))
    + [cond(grp, 2)]
    + send_pending(tok)
    + [VIBRATE],
    ['WFStringContentItem', 'WFURLContentItem'], ['ActionExtension', 'Watch'],
    no_input={'Name': 'WFWorkflowNoInputBehaviorAskForInput', 'Parameters': {'ItemClass': 'WFStringContentItem'}},
    questions=token_question())

# ---------- Capturer photo ----------
tok, grp, endif, photo = uid(), uid(), uid(), uid()
resized, jpeg, stamp, legend = uid(), uid(), uid(), uid()
capturer_photo = workflow(
    [token_action(tok),
     # Rien de partagé : on prend une photo. Sinon : l'image partagée.
     cond(grp, 0, WFCondition=101, WFInput={'Type': 'Variable', 'Variable': var(INPUT)}),
     act('takephoto', UUID=photo, WFCameraCaptureShowPreview=True),
     cond(grp, 1),
     act('getvariable', WFVariable=var(INPUT)),
     cond(grp, 2, UUID=endif),
     act('image.resize', UUID=resized, WFImageResizeKey='Longest Edge', WFImageResizeLength='1600',
         WFImage=var(out(endif, 'If Result'))),
     act('image.convert', UUID=jpeg, WFImageFormat='JPEG', WFImageCompressionQuality=0.7,
         WFImagePreserveMetadata=False, WFInput=var(out(resized, 'Resized Image')))]
    + stamp_actions(stamp)
    + [save_file(text(PENDING + '/', out(stamp, 'Formatted Date'), '.jpg'), out(jpeg, 'Converted Image'))]
    + keep(stamp, photo='oui')
    + [act('ask', UUID=legend, WFAskActionPrompt='Légende ? (facultatif)', WFInputType='Text', WFAskActionDefaultAnswer='')]
    + keep(stamp, photo='oui', body=text(out(legend, 'Provided Input')))
    + send_pending(tok)
    + [VIBRATE],
    ['WFImageContentItem'], ['ActionExtension'],
    no_input={'Name': 'WFWorkflowNoInputBehaviorPassthrough', 'Parameters': {}},
    questions=token_question(), glyph=59448)

# ---------- Agenda Apple : envoie les prochains événements de Calendrier à Brain ----------
# Une ligne par événement, séparées par ␞, champs séparés par une tabulation :
# calendrier, début, fin, journée entière, titre, lieu (voir sync_events dans supabase/schema.sql)
tok, events, rep, rep_end, joined, sent = uid(), uid(), uid(), uid(), uid(), uid()
DATE = "yyyy-MM-dd'T'HH:mm"
agenda_apple = workflow(
    [token_action(tok),
     act('getupcomingevents', UUID=events, WFGetUpcomingItemCount=150),
     act('repeat.each', GroupingIdentifier=rep, WFControlFlowMode=0, WFInput=var(out(events, 'Upcoming Events'))),
     act('gettext', WFTextActionText=text(repeat_item('Calendar'), '\t', repeat_item('Start Date', DATE), '\t',
                                          repeat_item('End Date', DATE), '\t', repeat_item('Is All Day'), '\t',
                                          repeat_item('Title'), '\t', repeat_item('Location'))),
     act('repeat.each', GroupingIdentifier=rep, WFControlFlowMode=2, UUID=rep_end),
     act('text.combine', UUID=joined, WFTextSeparator='Custom', WFTextCustomSeparator='␞',
         text=var(out(rep_end, 'Repeat Results'))),
     rpc_call('sync_events', tok, [('p_lines', text(out(joined, 'Combined Text')))], UUID=sent),
     act('notification', WFNotificationActionBody=text('Brain a reçu ', out(sent, 'Contents of URL'), ' événements de Calendrier'),
         WFNotificationActionSound=False)],
    [], [], questions=token_question(), glyph=59784, color=4292093695)

# ---------- Importer séance : fichier FIT, TCX ou GPX partagé depuis COROS ----------
# Le fichier part dans captures/inbox/<clé>/ puis son chemin est inscrit par capture_activity ;
# Brain le lit à l'ouverture (Sport > Historique), l'importe et le supprime.
tok, now, stamp, path, sent = uid(), uid(), uid(), uid(), uid()
importer_seance = workflow(
    [token_action(tok),
     act('date', UUID=now, WFDateActionMode='Current Date'),
     act('format.date', UUID=stamp, WFDateFormatStyle='Custom', WFDateFormat='yyyyMMdd-HHmmss',
         WFDate=text(out(now, 'Date'))),
     act('gettext', UUID=path, WFTextActionText=text('inbox/', out(tok, 'Jeton'), '/', out(stamp, 'Formatted Date'), '.act'), CustomOutputName='Chemin'),
     act('downloadurl', WFURL=text(URL + '/storage/v1/object/captures/', out(path, 'Chemin')), WFHTTPMethod='POST',
         ShowHeaders=True, WFHTTPHeaders=dictionary([('apikey', KEY), ('Content-Type', 'application/octet-stream')]),
         WFHTTPBodyType='File', WFRequestVariable=var(INPUT)),
     rpc_call('capture_activity', tok, [('p_path', text(out(path, 'Chemin')))], UUID=sent),
     VIBRATE],
    ['WFGenericFileContentItem'], ['ActionExtension'],
    questions=token_question(), glyph=59448, color=4292093695)

# ---------- Ouvrir Brain : lancé en touchant le widget ----------
# Une adresse web s'ouvre toujours dans Safari ; seule l'action « Ouvrir l'app » vise l'app de l'écran d'accueil.
# Son identifiant change d'un iPhone à l'autre : l'app est choisie à l'installation.
ouvrir_brain = workflow(
    [act('openapp')], [], [], glyph=59784, color=4282601983,
    questions=[{'ActionIndex': 0, 'Category': 'Parameter', 'ParameterKey': 'WFSelectedApp',
                'Text': 'Choisis Brain dans la liste des apps.'}])

os.makedirs(os.path.join(HERE, 'src'), exist_ok=True)
ONLY = sys.argv[1:]  # noms à fabriquer ; tous par défaut
for name, w in [('Capturer', capturer), ('Capturer photo', capturer_photo), ('Agenda Apple', agenda_apple), ('Importer séance', importer_seance),
                ('Ouvrir Brain', ouvrir_brain)]:
    if ONLY and name not in ONLY:
        continue
    w['WFWorkflowName'] = name
    src = os.path.join(HERE, 'src', name + '.shortcut')
    with open(src, 'wb') as f:
        plistlib.dump(w, f, fmt=plistlib.FMT_BINARY)
    dst = os.path.join(HERE, name + '.shortcut')
    r = subprocess.run(['shortcuts', 'sign', '--mode', 'anyone', '--input', src, '--output', dst],
                       capture_output=True, text=True)
    print(name, 'signé' if r.returncode == 0 and os.path.exists(dst) else 'ÉCHEC : ' + (r.stderr or r.stdout).strip())

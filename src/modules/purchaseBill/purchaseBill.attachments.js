/**
 * Kinds of the attachments of a bill (pure, no mongoose, unit tested). `attachments` stays the list of medias (as
 * every purchase document has it); `attachmentKinds` says what each one is. A media without an entry is `OTHER`
 * (files uploaded before kinds existed).
 */
const { ATTACHMENT_KIND, ATTACHMENT_KIND_LABEL, SINGLE_ATTACHMENT_KINDS } = require('./purchaseBill.constant');

const idOf = (value) => String((value && (value._id || value.id)) || value);

/** What `count` new files of `kind` would break, as a message; null when they can be added. */
const attachmentKindError = (kind, count) => {
  if (!Object.values(ATTACHMENT_KIND).includes(kind)) return 'Jenis lampiran tidak valid';
  if (SINGLE_ATTACHMENT_KINDS.includes(kind) && count > 1) {
    return `${ATTACHMENT_KIND_LABEL[kind]} hanya satu berkas per faktur`;
  }
  return null;
};

/**
 * Add new medias of one kind. A vendor invoice or tax invoice replaces the active file of that kind (it is taken
 * off the bill; the media itself is kept).
 * @param {{attachments: Array, attachmentKinds: Array<{media, kind}>}} current
 * @param {Array} mediaIds - the uploaded medias
 * @param {string} kind - ATTACHMENT_KIND
 * @returns {{attachments: string[], attachmentKinds: Array<{media: string, kind: string}>, replaced: string[]}}
 */
const addKindedAttachments = (current, mediaIds, kind) => {
  const kinds = (current.attachmentKinds || []).map((k) => ({ media: idOf(k.media), kind: k.kind }));
  const replaced = SINGLE_ATTACHMENT_KINDS.includes(kind) ? kinds.filter((k) => k.kind === kind).map((k) => k.media) : [];
  const gone = new Set(replaced);
  const added = mediaIds.map(idOf);
  return {
    attachments: [...(current.attachments || []).map(idOf).filter((id) => !gone.has(id)), ...added],
    attachmentKinds: [...kinds.filter((k) => !gone.has(k.media)), ...added.map((media) => ({ media, kind }))],
    replaced,
  };
};

/**
 * The attachments as the frontend reads them: each media with its `kind` and `kindLabel`.
 * @param {Array<Object|string>} attachments - populated medias (or ids)
 * @param {Array<{media, kind}>} attachmentKinds
 */
const withAttachmentKinds = (attachments, attachmentKinds) => {
  const kindOf = new Map((attachmentKinds || []).map((k) => [idOf(k.media), k.kind]));
  return (attachments || []).map((a) => {
    const kind = kindOf.get(idOf(a)) || ATTACHMENT_KIND.OTHER;
    const media = a && typeof a === 'object' ? a : { id: idOf(a) };
    return { ...media, kind, kindLabel: ATTACHMENT_KIND_LABEL[kind] };
  });
};

module.exports = { attachmentKindError, addKindedAttachments, withAttachmentKinds };

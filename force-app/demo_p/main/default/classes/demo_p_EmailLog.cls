/**
 * demo_p lightweight FIM demo: puts the demo's emails on the record's Activity timeline (ESS and Audit Visit pages).
 * The emails go to users (user Ids / setTargetObjectId(user)), and Salesforce only saves an email as an activity with a
 * WhatId when the target is a contact or lead, so each email is logged by hand after a successful send:
 *  - an EmailMessage: Status 3 (Sent), outgoing, RelatedToId = the visit, subject, text body, from (the sending user), to
 *    (the recipients' addresses), sent now. Salesforce adds the Email task behind it (TaskSubtype Email, Completed,
 *    WhatId = the visit); the other demos' Task triggers (SDO_Tool_SalesforceRewind_Task, XOMTaskTrigger) accept it;
 *  - EmailMessageRelation rows for the sender and the recipient users, so the timeline names them (they replace the
 *    address-only rows Salesforce makes from the From / To text);
 *  - the PDF that was sent, if any: a ContentDocumentLink to the EmailMessage. In this org another demo's trigger
 *    (RosterEntitiesCreationTrigger) refuses every file link to an email that has no Case (ListException), so the PDF is
 *    then attached as an Attachment copy instead.
 * Never throws: a logging failure only becomes a note for the caller's log; it never fails the send or the job.
 */
public without sharing class demo_p_EmailLog {
    @TestVisible static Integer logged = 0;

    public class Entry {
        public Id relatedToId;
        public Messaging.SingleEmailMessage mail;
        public Id contentDocumentId;
        public String fileName;
        public Blob fileBody;
        public Entry(Id relatedToId, Messaging.SingleEmailMessage mail) {
            this.relatedToId = relatedToId;
            this.mail = mail;
        }
        /** The file that was attached to the email (shown on the logged email). */
        public Entry withFile(Id contentDocumentId, String fileName, Blob fileBody) {
            this.contentDocumentId = contentDocumentId;
            this.fileName = fileName;
            this.fileBody = fileBody;
            return this;
        }
    }

    /** Logs one EmailMessage per entry. Returns failure notes by relatedToId (no key when everything was logged). */
    public static Map<Id, List<String>> log(List<Entry> entries) {
        Map<Id, List<String>> notes = new Map<Id, List<String>>();
        if (entries == null || entries.isEmpty()) return notes;
        try {
            // recipients: user Ids in the To list or the target object; plain addresses are kept as text
            Set<Id> userIds = new Set<Id>();
            for (Entry e : entries) userIds.addAll(recipientIds(e.mail));
            Map<Id, User> users = new Map<Id, User>([SELECT Id, Email FROM User WHERE Id IN :userIds]);

            List<EmailMessage> msgs = new List<EmailMessage>();
            List<Entry> msgEntry = new List<Entry>();
            for (Entry e : entries) {
                if (e == null || e.mail == null || e.relatedToId == null) continue;
                List<String> to = new List<String>();
                for (Id u : recipientIds(e.mail)) if (users.containsKey(u) && String.isNotBlank(users.get(u).Email)) to.add(users.get(u).Email);
                to.addAll(plainAddresses(e.mail));
                msgs.add(new EmailMessage(Status = '3', Incoming = false, RelatedToId = e.relatedToId, MessageDate = System.now(),
                    Subject = left(e.mail.getSubject(), 3000), TextBody = left(e.mail.getPlainTextBody(), 32000),
                    FromName = UserInfo.getName(), FromAddress = UserInfo.getUserEmail(), ToAddress = left(String.join(to, '; '), 4000)));
                msgEntry.add(e);
            }
            if (msgs.isEmpty()) return notes;
            List<Database.SaveResult> res = Database.insert(msgs, false);

            List<EmailMessageRelation> rels = new List<EmailMessageRelation>();
            List<Id> relVisit = new List<Id>();
            List<ContentDocumentLink> links = new List<ContentDocumentLink>();
            List<Entry> linkEntry = new List<Entry>();
            List<Id> linkMsg = new List<Id>();
            for (Integer i = 0; i < res.size(); i++) {
                Entry e = msgEntry[i];
                if (!res[i].isSuccess()) {
                    note(notes, e.relatedToId, 'Email not logged on the activity timeline (' + res[i].getErrors()[0].getMessage().left(80) + ')');
                    continue;
                }
                logged++;
                Id msgId = res[i].getId();
                rels.add(new EmailMessageRelation(EmailMessageId = msgId, RelationId = UserInfo.getUserId(), RelationType = 'FromAddress',
                                                  RelationAddress = UserInfo.getUserEmail()));
                relVisit.add(e.relatedToId);
                for (Id u : recipientIds(e.mail)) {
                    if (!users.containsKey(u)) continue;
                    rels.add(new EmailMessageRelation(EmailMessageId = msgId, RelationId = u, RelationType = 'ToAddress', RelationAddress = users.get(u).Email));
                    relVisit.add(e.relatedToId);
                }
                if (e.contentDocumentId != null) {
                    links.add(new ContentDocumentLink(ContentDocumentId = e.contentDocumentId, LinkedEntityId = msgId, ShareType = 'V'));
                    linkEntry.add(e);
                    linkMsg.add(msgId);
                }
            }
            if (!rels.isEmpty()) {
                Set<Id> warned = new Set<Id>();
                List<Database.SaveResult> rr = Database.insert(rels, false);
                for (Integer i = 0; i < rr.size(); i++) {
                    if (!rr[i].isSuccess() && warned.add(relVisit[i])) {
                        note(notes, relVisit[i], 'Logged email has no recipient links (' + rr[i].getErrors()[0].getMessage().left(80) + ')');
                    }
                }
            }
            if (!links.isEmpty()) attachFiles(links, linkEntry, linkMsg, notes);
        } catch (Exception ex) {
            for (Entry e : entries) {
                if (e != null && e.relatedToId != null) note(notes, e.relatedToId, 'Email not logged on the activity timeline (' + ex.getMessage().left(80) + ')');
            }
        }
        return notes;
    }

    /** File link to the email; where it is refused, an Attachment copy of the PDF. */
    static void attachFiles(List<ContentDocumentLink> links, List<Entry> linkEntry, List<Id> linkMsg, Map<Id, List<String>> notes) {
        List<Database.SaveResult> lr;
        try {
            lr = Database.insert(links, false);
        } catch (Exception ex) {
            lr = null;
            System.debug(LoggingLevel.WARN, 'demo_p email file link refused: ' + ex.getMessage());
        }
        List<Attachment> atts = new List<Attachment>();
        List<Entry> attEntry = new List<Entry>();
        for (Integer i = 0; i < links.size(); i++) {
            if (lr != null && lr[i].isSuccess()) continue;
            if (lr != null) System.debug(LoggingLevel.INFO, 'demo_p email file link refused: ' + lr[i].getErrors()[0].getMessage());
            Entry e = linkEntry[i];
            if (e.fileBody == null) { note(notes, e.relatedToId, 'PDF not attached to the logged email'); continue; }
            atts.add(new Attachment(ParentId = linkMsg[i], Name = String.isBlank(e.fileName) ? 'file.pdf' : e.fileName.left(255),
                                    Body = e.fileBody, ContentType = 'application/pdf'));
            attEntry.add(e);
        }
        if (atts.isEmpty()) return;
        List<Database.SaveResult> ar = Database.insert(atts, false);
        for (Integer i = 0; i < ar.size(); i++) {
            if (!ar[i].isSuccess()) note(notes, attEntry[i].relatedToId, 'PDF not attached to the logged email (' + ar[i].getErrors()[0].getMessage().left(80) + ')');
        }
    }

    /** User Ids among the To addresses and the target object. */
    @TestVisible static List<Id> recipientIds(Messaging.SingleEmailMessage m) {
        List<Id> out = new List<Id>();
        if (m == null) return out;
        Set<Id> seen = new Set<Id>();
        List<String> raw = new List<String>();
        if (m.getToAddresses() != null) raw.addAll(m.getToAddresses());
        if (m.getTargetObjectId() != null) raw.add(m.getTargetObjectId());
        for (String s : raw) {
            Id u = userId(s);
            if (u != null && seen.add(u)) out.add(u);
        }
        return out;
    }

    static List<String> plainAddresses(Messaging.SingleEmailMessage m) {
        List<String> out = new List<String>();
        if (m.getToAddresses() == null) return out;
        for (String s : m.getToAddresses()) if (userId(s) == null && String.isNotBlank(s)) out.add(s.trim());
        return out;
    }

    static Id userId(String s) {
        if (String.isBlank(s) || s.contains('@')) return null;
        try {
            Id i = Id.valueOf(s.trim());
            return i.getSObjectType() == User.SObjectType ? i : null;
        } catch (Exception e) {
            return null;
        }
    }

    static String left(String s, Integer n) { return s == null ? null : s.left(n); }

    static void note(Map<Id, List<String>> notes, Id key, String line) {
        if (!notes.containsKey(key)) notes.put(key, new List<String>());
        notes.get(key).add(line);
    }

    /** Adds the logging notes to a caller's notes map. */
    public static void addNotes(Map<Id, List<String>> target, Map<Id, List<String>> fromLog) {
        for (Id k : fromLog.keySet()) {
            if (!target.containsKey(k)) target.put(k, new List<String>());
            target.get(k).addAll(fromLog.get(k));
        }
    }
}

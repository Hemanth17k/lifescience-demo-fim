/**
 * demo_p lightweight FIM demo, Stage 6 §6.8: the Audit Report PDF.
 * demo_p_AuditHooks queues it in the transaction that submits an audit, right after the tally (live, or when an offline
 * submit syncs: the same Visit trigger), so it runs as the rep who submitted:
 *  1. renders page demo_p_AuditPdf (renderAs pdf) before any DML (getContentAsPDF counts as a callout);
 *  2. saves it as a ContentVersion with FirstPublishLocationId = the audit (Files), "Audit-<number>_<location>_<yyyy-MM-dd>",
 *     and shares it as Collaborator with the office users who can reconcile (custom permission demo_p_Recon): the Visit
 *     link only gives them Viewer, and a new version needs Collaborator;
 *  3. emails the rep (audit owner) and the user who created the audit (Back Office; the admin for scenario audits),
 *     active users only, no attachment, and logs the email on the audit's Activity timeline (demo_p_EmailLog).
 * It is queued again when the office reconciles a Discrepancy (Discrepancy -> Completed, the Run on the tally card), as
 * the office user: the PDF is rendered again and saved as a NEW VERSION of the same file (status still Submitted, Recon column,
 * Reconciled date); no email. An audit that is Completed at submit gets one PDF only.
 * Outcome lines go to the debug log: audits have no SAP panel. Never throws.
 * Idempotent:
 *  - submit: skipped when the audit already has an audit PDF made for this submission (created at or after the tally
 *    snapshot; a resubmit makes new tally rows, so it gets a new file);
 *  - reconcile: skipped when the newest version already shows the current tally (Description carries a fingerprint
 *    of the status and the tally figures).
 */
public without sharing class demo_p_AuditPdfJob implements Queueable, Database.AllowsCallouts {
    public static final String TITLE_PREFIX = 'Audit-';
    static final String DESCRIPTION = 'demo_p Audit report';
    @TestVisible static Set<String> enqueued = new Set<String>(); // per transaction: S<id> / R<id>
    @TestVisible static Integer emailsSent = 0;
    @TestVisible static Integer pdfsSaved = 0;
    @TestVisible static Integer versionsSaved = 0;
    @TestVisible static List<String> lastNotes = new List<String>();

    final Set<Id> submittedIds;
    final Set<Id> reconciledIds;
    public demo_p_AuditPdfJob(Set<Id> submittedIds, Set<Id> reconciledIds) {
        this.submittedIds = new Set<Id>(submittedIds);
        this.reconciledIds = new Set<Id>(reconciledIds);
    }

    /** After the tally of a submit: PDF + email. Never throws; the submit must not fail because of the PDF. */
    public static void enqueueSubmitted(Set<Id> ids) { enqueue(ids, new Set<Id>()); }
    /** After the office reconciled a Discrepancy: new version of the PDF, no email. Never throws. */
    public static void enqueueReconciled(Set<Id> ids) { enqueue(new Set<Id>(), ids); }

    static void enqueue(Set<Id> sub, Set<Id> rec) {
        try {
            Set<Id> s = new Set<Id>(), r = new Set<Id>();
            for (Id i : sub) if (!enqueued.contains('S' + i)) s.add(i);
            for (Id i : rec) if (!enqueued.contains('R' + i)) r.add(i);
            if (s.isEmpty() && r.isEmpty()) return;
            if (Limits.getQueueableJobs() >= Limits.getLimitQueueableJobs()) { // the LimitException itself can't be caught
                System.debug(LoggingLevel.WARN, 'demo_p Audit PDF not queued (queueable limit): ' + s + ' ' + r);
                return;
            }
            System.enqueueJob(new demo_p_AuditPdfJob(s, r));
            for (Id i : s) enqueued.add('S' + i);
            for (Id i : r) enqueued.add('R' + i);
        } catch (Exception e) {
            System.debug(LoggingLevel.WARN, 'demo_p Audit PDF not queued: ' + e.getMessage());
        }
    }

    public void execute(QueueableContext qc) {
        try {
            run(submittedIds, reconciledIds);
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'demo_p Audit PDF job failed: ' + e.getMessage() + ' ' + e.getStackTraceString());
        }
    }

    public static void run(Set<Id> submittedIds, Set<Id> reconciledIds) {
        Set<Id> ids = new Set<Id>(submittedIds);
        ids.addAll(reconciledIds);
        Map<Id, Visit> visits = new Map<Id, Visit>([SELECT Id, Name, RecordTypeId, OwnerId, CreatedById, Place.Name, demo_p_Audit_Status__c,
                                                           demo_p_Submitted_On__c
                                                    FROM Visit WHERE Id IN :ids]);
        Map<Id, List<String>> notes = new Map<Id, List<String>>();
        Map<Id, Datetime> snapshot = new Map<Id, Datetime>();
        Map<Id, String> state = tallyState(visits.keySet(), snapshot);
        Map<Id, ContentVersion> current = currentPdfs(visits.values(), snapshot);

        // what to do per audit: a new file (+ email after a submit) or a new version (reconciled)
        Set<Id> newFile = new Set<Id>(), mailTo = new Set<Id>(), newVersion = new Set<Id>();
        for (Visit v : visits.values()) {
            notes.put(v.Id, new List<String>());
            if (!demo_p_Config.isAuditVisit(v) || !RESULT.contains(v.demo_p_Audit_Status__c)) continue;
            ContentVersion cur = current.get(v.Id);
            if (submittedIds.contains(v.Id) && cur == null) {
                newFile.add(v.Id);
                mailTo.add(v.Id);
            } else if (reconciledIds.contains(v.Id) && v.demo_p_Audit_Status__c == 'Completed') {
                if (cur == null) newFile.add(v.Id); // the submit's file is missing: make one, still no email
                else if (cur.Description == null || !cur.Description.contains(state.get(v.Id))) newVersion.add(v.Id);
            }
        }

        // 1. render (callouts) before any DML
        Map<Id, Blob> pdfs = new Map<Id, Blob>();
        Set<Id> todo = new Set<Id>(newFile);
        todo.addAll(newVersion);
        for (Id vId : todo) {
            try {
                pdfs.put(vId, render(vId));
            } catch (Exception e) {
                notes.get(vId).add('Audit PDF not created (' + e.getMessage().left(80) + ')');
            }
        }

        // 2. save: a new version of the current file, or a new file on the audit
        List<ContentVersion> cvs = new List<ContentVersion>();
        List<Id> cvVisit = new List<Id>();
        for (Id vId : pdfs.keySet()) {
            Visit v = visits.get(vId);
            String title = fileTitle(v);
            ContentVersion cv = new ContentVersion(Title = title, PathOnClient = title + '.pdf', VersionData = pdfs.get(vId),
                                                   Description = DESCRIPTION + ' (' + state.get(vId) + ')');
            if (newVersion.contains(vId)) {
                cv.ContentDocumentId = current.get(vId).ContentDocumentId;
                cv.ReasonForChange = 'Reconciled by the office: audit Completed';
            } else {
                cv.FirstPublishLocationId = vId;
            }
            cvs.add(cv);
            cvVisit.add(vId);
        }
        Map<Id, ContentVersion> savedNew = new Map<Id, ContentVersion>();
        if (!cvs.isEmpty()) {
            List<Database.SaveResult> res = Database.insert(cvs, false);
            List<ContentVersion> retry = new List<ContentVersion>();
            for (Integer i = 0; i < res.size(); i++) {
                Id vId = cvVisit[i];
                ContentVersion cv = cvs[i];
                Boolean isVersion = newVersion.contains(vId);
                if (res[i].isSuccess() && isVersion) {
                    versionsSaved++;
                    notes.get(vId).add('Audit PDF saved as a new version — ' + cv.PathOnClient);
                } else if (res[i].isSuccess()) {
                    pdfsSaved++;
                    savedNew.put(vId, cv);
                    notes.get(vId).add('Audit PDF saved to Files — ' + cv.PathOnClient);
                } else if (isVersion) {
                    // e.g. no Collaborator access to the file: keep the reconciled report anyway, as a file of its own
                    notes.get(vId).add('Audit PDF version not saved (' + res[i].getErrors()[0].getMessage().left(80) + '); saved as a new file');
                    retry.add(new ContentVersion(Title = cv.Title, PathOnClient = cv.PathOnClient, VersionData = cv.VersionData,
                                                 Description = cv.Description, FirstPublishLocationId = vId));
                } else {
                    notes.get(vId).add('Audit PDF not saved (' + res[i].getErrors()[0].getMessage().left(80) + ')');
                }
            }
            if (!retry.isEmpty()) {
                List<Database.SaveResult> rr = Database.insert(retry, false);
                for (Integer i = 0; i < rr.size(); i++) {
                    if (rr[i].isSuccess()) pdfsSaved++;
                    else notes.get(retry[i].FirstPublishLocationId).add('Audit PDF not saved (' + rr[i].getErrors()[0].getMessage().left(80) + ')');
                }
            }
        }

        // 3. Collaborator for the office on new files, 4. email after a submit (deliverability may be off: failures are only logged)
        if (!savedNew.isEmpty()) shareWithOffice(savedNew, notes);
        Set<Id> mailNow = new Set<Id>();
        for (Id vId : mailTo) if (savedNew.containsKey(vId)) mailNow.add(vId);
        if (!mailNow.isEmpty()) emailSubmitted(visits, mailNow, notes);

        lastNotes = new List<String>();
        for (Id vId : notes.keySet()) {
            for (String n : notes.get(vId)) lastNotes.add(visits.get(vId).Name + ': ' + n);
        }
        if (!lastNotes.isEmpty()) System.debug(LoggingLevel.INFO, 'demo_p Audit PDF: ' + String.join(lastNotes, ' | '));
    }

    static final Set<String> RESULT = new Set<String>{ 'Submitted', 'Discrepancy', 'Completed' };

    /** getContent* returns no real PDF in tests. */
    @TestVisible static Blob render(Id visitId) {
        if (Test.isRunningTest()) return Blob.valueOf('%PDF-1.4 demo_p audit test');
        PageReference p = Page.demo_p_AuditPdf;
        p.getParameters().put('id', visitId);
        return p.getContentAsPDF();
    }

    /** Audit-<number>_<location>_<submitted yyyy-MM-dd>; characters that file systems reject are dropped. */
    public static String fileTitle(Visit v) {
        String place = (v.Place == null || v.Place.Name == null ? 'Location' : v.Place.Name).replaceAll('[\\\\/:*?"<>|]', '').normalizeSpace();
        String day = v.demo_p_Submitted_On__c == null ? '' : '_' + v.demo_p_Submitted_On__c.format('yyyy-MM-dd');
        return (TITLE_PREFIX + v.Name + '_' + place + day).left(250);
    }

    /**
     * Per audit: a fingerprint of the status and the tally figures (what the PDF shows), and in `snapshot` the time this
     * submission's tally rows were made (Submitted On when there are none).
     */
    @TestVisible static Map<Id, String> tallyState(Set<Id> ids, Map<Id, Datetime> snapshot) {
        Map<Id, List<String>> parts = new Map<Id, List<String>>();
        for (Visit v : [SELECT Id, demo_p_Audit_Status__c, demo_p_Submitted_On__c FROM Visit WHERE Id IN :ids]) {
            parts.put(v.Id, new List<String>{ v.demo_p_Audit_Status__c });
            snapshot.put(v.Id, v.demo_p_Submitted_On__c);
        }
        Map<Id, Datetime> firstTally = new Map<Id, Datetime>();
        for (demo_p_Scan_Line__c t : [SELECT Id, demo_p_Visit__c, CreatedDate, demo_p_Expected__c, demo_p_Scanned__c, demo_p_Accounted__c, demo_p_Recon__c
                                      FROM demo_p_Scan_Line__c WHERE demo_p_Visit__c IN :ids AND demo_p_Row_Type__c = 'Tally' ORDER BY Id]) {
            parts.get(t.demo_p_Visit__c).add(t.Id + ':' + t.demo_p_Expected__c + ':' + t.demo_p_Scanned__c + ':' + t.demo_p_Accounted__c + ':' + t.demo_p_Recon__c);
            Datetime f = firstTally.get(t.demo_p_Visit__c);
            if (f == null || t.CreatedDate < f) firstTally.put(t.demo_p_Visit__c, t.CreatedDate);
        }
        snapshot.putAll(firstTally);
        Map<Id, String> out = new Map<Id, String>();
        for (Id vId : parts.keySet()) {
            out.put(vId, 'tally ' + EncodingUtil.convertToHex(Crypto.generateDigest('MD5', Blob.valueOf(String.join(parts.get(vId), '|')))).left(12));
        }
        return out;
    }

    /** Newest audit PDF per audit made for the current submission (at or after its snapshot), with its latest version. */
    static Map<Id, ContentVersion> currentPdfs(List<Visit> visits, Map<Id, Datetime> snapshot) {
        Map<Id, ContentVersion> out = new Map<Id, ContentVersion>();
        if (visits.isEmpty()) return out;
        Map<Id, Visit> byId = new Map<Id, Visit>(visits);
        Map<Id, Id> docVisit = new Map<Id, Id>();
        for (ContentDocumentLink l : [SELECT LinkedEntityId, ContentDocumentId, ContentDocument.Title, ContentDocument.FileExtension, ContentDocument.CreatedDate
                                      FROM ContentDocumentLink WHERE LinkedEntityId IN :byId.keySet() ORDER BY ContentDocument.CreatedDate DESC]) {
            if (docVisit.values().contains(l.LinkedEntityId)) continue; // newest first: keep one per audit
            Datetime from0 = demo_p_EssPdfJob.since(snapshot.get(l.LinkedEntityId));
            if (l.ContentDocument.Title != null && l.ContentDocument.Title.startsWith(TITLE_PREFIX) && l.ContentDocument.FileExtension == 'pdf'
                && (from0 == null || l.ContentDocument.CreatedDate >= from0)) {
                docVisit.put(l.ContentDocumentId, l.LinkedEntityId);
            }
        }
        if (docVisit.isEmpty()) return out;
        for (ContentVersion cv : [SELECT Id, ContentDocumentId, Description, CreatedDate FROM ContentVersion
                                  WHERE ContentDocumentId IN :docVisit.keySet() AND IsLatest = true]) {
            out.put(docVisit.get(cv.ContentDocumentId), cv);
        }
        return out;
    }

    /** Collaborator links for the active users with demo_p_Recon (the office's Run), so their regenerate can add a version. */
    static void shareWithOffice(Map<Id, ContentVersion> savedNew, Map<Id, List<String>> notes) {
        try {
            Set<Id> office = new Set<Id>();
            List<CustomPermission> cp = [SELECT Id FROM CustomPermission WHERE DeveloperName = 'demo_p_Recon' LIMIT 1];
            if (!cp.isEmpty()) {
                for (PermissionSetAssignment a : [SELECT AssigneeId FROM PermissionSetAssignment WHERE Assignee.IsActive = true
                                                  AND PermissionSetId IN (SELECT ParentId FROM SetupEntityAccess WHERE SetupEntityId = :cp[0].Id)]) {
                    office.add(a.AssigneeId);
                }
            }
            office.remove(UserInfo.getUserId()); // the owner of the file
            if (office.isEmpty()) return;
            Map<Id, Id> visitByCv = new Map<Id, Id>();
            for (Id vId : savedNew.keySet()) visitByCv.put(savedNew.get(vId).Id, vId);
            List<ContentDocumentLink> links = new List<ContentDocumentLink>();
            List<Id> linkVisit = new List<Id>();
            for (ContentVersion cv : [SELECT Id, ContentDocumentId FROM ContentVersion WHERE Id IN :visitByCv.keySet()]) {
                for (Id u : office) {
                    links.add(new ContentDocumentLink(ContentDocumentId = cv.ContentDocumentId, LinkedEntityId = u, ShareType = 'C'));
                    linkVisit.add(visitByCv.get(cv.Id));
                }
            }
            Set<Id> warned = new Set<Id>();
            List<Database.SaveResult> res = Database.insert(links, false);
            for (Integer i = 0; i < res.size(); i++) {
                if (!res[i].isSuccess() && warned.add(linkVisit[i])) {
                    notes.get(linkVisit[i]).add('Audit PDF not shared with the office (' + res[i].getErrors()[0].getMessage().left(80) + ')');
                }
            }
        } catch (Exception e) {
            for (Id vId : savedNew.keySet()) notes.get(vId).add('Audit PDF not shared with the office (' + e.getMessage().left(80) + ')');
        }
    }

    /** The submit email: rep (owner) + the user who created the audit; active users only, de-duplicated; no attachment. */
    static void emailSubmitted(Map<Id, Visit> visits, Set<Id> vIds, Map<Id, List<String>> notes) {
        Set<Id> userIds = new Set<Id>();
        for (Id vId : vIds) { userIds.add(visits.get(vId).OwnerId); userIds.add(visits.get(vId).CreatedById); }
        Map<Id, User> active = new Map<Id, User>([SELECT Id FROM User WHERE Id IN :userIds AND IsActive = true]);
        List<Messaging.SingleEmailMessage> mails = new List<Messaging.SingleEmailMessage>();
        List<Id> mailVisit = new List<Id>();
        List<Integer> mailCount = new List<Integer>();
        for (Id vId : vIds) {
            List<String> to = recipients(visits.get(vId), active.keySet());
            if (to.isEmpty()) { notes.get(vId).add('Audit PDF not emailed (no active recipient)'); continue; }
            demo_p_AuditPdfController c = new demo_p_AuditPdfController(vId);
            Messaging.SingleEmailMessage m = new Messaging.SingleEmailMessage();
            m.setToAddresses(to); // user Ids: the rep and the creator
            m.setSaveAsActivity(false);
            m.setSubject(subject(c));
            m.setPlainTextBody(body(c));
            mails.add(m);
            mailVisit.add(vId);
            mailCount.add(to.size());
        }
        if (mails.isEmpty()) return;
        List<demo_p_EmailLog.Entry> logs = new List<demo_p_EmailLog.Entry>();
        try {
            List<Messaging.SendEmailResult> res = Messaging.sendEmail(mails, false);
            for (Integer i = 0; i < res.size(); i++) {
                if (res[i].isSuccess()) {
                    emailsSent++;
                    notes.get(mailVisit[i]).add('Audit PDF emailed to ' + mailCount[i] + (mailCount[i] == 1 ? ' person' : ' people'));
                    logs.add(new demo_p_EmailLog.Entry(mailVisit[i], mails[i]));
                } else {
                    notes.get(mailVisit[i]).add('Audit email not sent (' + res[i].getErrors()[0].getMessage().left(80) + ')');
                }
            }
        } catch (Exception e) {
            for (Id vId : mailVisit) notes.get(vId).add('Audit email not sent (' + e.getMessage().left(80) + ')');
        }
        demo_p_EmailLog.addNotes(notes, demo_p_EmailLog.log(logs)); // on the audit's Activity timeline
    }

    /** The rep (owner) and the user who created the audit, active only, once each (user Ids as To addresses). */
    @TestVisible static List<String> recipients(Visit v, Set<Id> activeIds) {
        Set<Id> seen = new Set<Id>();
        List<String> out = new List<String>();
        for (Id u : new List<Id>{ v.OwnerId, v.CreatedById }) {
            if (u != null && activeIds.contains(u) && seen.add(u)) out.add(u);
        }
        return out;
    }

    @TestVisible static String subject(demo_p_AuditPdfController c) {
        return 'Audit ' + c.auditNumber + ' submitted — ' + c.locationName;
    }

    @TestVisible static String body(demo_p_AuditPdfController c) {
        String result = c.auditStatus == 'Completed' ? 'Completed — every line matches'
            : c.auditStatus == 'Discrepancy' ? 'Discrepancy — ' + c.missingUnits + ' missing, ' + c.extraUnits + ' extra'
            : c.auditStatus;
        String expiry = c.expiredCount + c.expiringCount == 0 ? 'none'
            : c.expiredCount + ' expired, ' + c.expiringCount + ' expiring within ' + c.expiringDays + ' days';
        return String.join(new List<String>{
            c.primaryOwner + ' submitted audit ' + c.auditNumber + ' for ' + c.locationName + (c.hasAccount ? ' (' + c.accountName + ')' : '')
                + ' on ' + c.submittedDay + '.',
            '',
            'Result: ' + result,
            'Expiry: ' + expiry,
            '',
            'The audit report PDF is saved in Files on the audit:',
            URL.getOrgDomainUrl().toExternalForm() + '/' + c.visitId }, '\n');
    }
}

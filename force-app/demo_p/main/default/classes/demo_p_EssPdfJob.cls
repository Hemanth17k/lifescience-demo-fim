/**
 * demo_p lightweight FIM demo, Stage 4 §4.10: the ESS PDF after submit (live or after an offline sync).
 * demo_p_EssSubmitService.submit enqueues one job per transaction; it runs as the user who submitted (the rep).
 *  0. in the submit transaction (enqueue): the signature PNG (demo_p_Signature__c, a data URL) becomes a file on the visit
 *     ("Signature_ESS-<number>.png"); the PDF engine shows images from file URLs but not from data: URIs, and the file
 *     must be committed before the render request can fetch it;
 *  1. renders page demo_p_EssPdf (renderAs pdf) for each visit, before any DML (getContentAsPDF counts as a callout);
 *  2. saves it as a ContentVersion with FirstPublishLocationId = the visit (Files on the Visit pages);
 *  3. emails it to the visit owner and the co-owners (demo_p_ESS_Co_Owner__c users) and logs the sent email, with the PDF,
 *     on the visit's Activity timeline (demo_p_EmailLog: emails to users can't be saved as activities by sendEmail);
 *  4. once the visit has the PDF of this submission, hard-deletes the signature file(s) ("Signature_ESS-<number>.png",
 *     also out of the Recycle Bin) and clears demo_p_Signature__c (user request 2026-12-13: the signature image is kept
 *     in the PDF only). Signed By, Signer Title and Signed On stay, so the screens and a later render still show who
 *     signed. A failed PDF keeps the signature, so a retry can still render it;
 *  5. writes one line per outcome to the visit's SAP panel text (demo_p_SAP_Log__c), e.g. a failed email.
 * Never throws: every existing test that submits inside startTest / stopTest runs this job.
 * Idempotent: a visit that already has an ESS PDF created at or after its demo_p_Submitted_On__c is skipped,
 * so a second run makes nothing (except removing a signature left over from a failed clean-up); a resubmit
 * (new Submitted On) gets a new PDF.
 */
public without sharing class demo_p_EssPdfJob implements Queueable, Database.AllowsCallouts {
    public static final String TITLE_PREFIX = 'ESS-';
    public static final String SIG_TITLE_PREFIX = 'Signature_ESS-'; // not 'ESS-': PDF lookups must not pick it up
    @TestVisible static Set<Id> enqueued = new Set<Id>();  // per transaction: a trigger re-fire doesn't queue a second job
    @TestVisible static Integer emailsSent = 0;
    @TestVisible static Integer pdfsSaved = 0;
    @TestVisible static Boolean failRenderForTest = false;
    @TestVisible static Integer signaturesPurged = 0; // emptyRecycleBin successes (tests can't see the purge: ALL ROWS still returns the row)

    final Set<Id> visitIds;
    public demo_p_EssPdfJob(Set<Id> visitIds) { this.visitIds = new Set<Id>(visitIds); }

    /** Queues one job for the visits not queued yet in this transaction. Never throws; the submit must not fail because of the PDF. */
    public static void enqueue(Set<Id> ids) {
        try {
            Set<Id> todo = new Set<Id>(ids);
            todo.removeAll(enqueued);
            if (todo.isEmpty()) return;
            saveSignatures(todo);
            if (Limits.getQueueableJobs() >= Limits.getLimitQueueableJobs()) { // the LimitException itself can't be caught
                System.debug(LoggingLevel.WARN, 'demo_p ESS PDF not queued (queueable limit): ' + todo);
                return;
            }
            System.enqueueJob(new demo_p_EssPdfJob(todo));
            enqueued.addAll(todo);
        } catch (Exception e) {
            System.debug(LoggingLevel.WARN, 'demo_p ESS PDF not queued: ' + e.getMessage());
        }
    }

    /** Signed visits: the signature PNG as a file on the visit, for the PDF page. Never throws; the submit must not fail because of it. */
    @TestVisible static void saveSignatures(Set<Id> ids) {
        try {
            String prefix = demo_p_EssPdfController.PNG_PREFIX;
            List<ContentVersion> cvs = new List<ContentVersion>();
            for (Visit v : [SELECT Id, Name, demo_p_Signature__c, demo_p_Signed_By__c FROM Visit WHERE Id IN :ids]) {
                if (String.isBlank(v.demo_p_Signed_By__c) || v.demo_p_Signature__c == null || !v.demo_p_Signature__c.startsWith(prefix)) continue;
                String title = SIG_TITLE_PREFIX + v.Name;
                cvs.add(new ContentVersion(Title = title, PathOnClient = title + '.png', FirstPublishLocationId = v.Id,
                                           VersionData = EncodingUtil.base64Decode(v.demo_p_Signature__c.substring(prefix.length())),
                                           Description = 'demo_p ESS authorization signature (image used in the ESS PDF)'));
            }
            if (cvs.isEmpty()) return;
            for (Database.SaveResult r : Database.insert(cvs, false)) {
                if (!r.isSuccess()) System.debug(LoggingLevel.WARN, 'demo_p signature file not saved: ' + r.getErrors()[0].getMessage());
            }
        } catch (Exception e) {
            System.debug(LoggingLevel.WARN, 'demo_p signature file not saved: ' + e.getMessage());
        }
    }

    public void execute(QueueableContext qc) {
        try {
            run(visitIds);
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'demo_p ESS PDF job failed: ' + e.getMessage() + ' ' + e.getStackTraceString());
        }
    }

    public static void run(Set<Id> ids) {
        Map<Id, Visit> visits = new Map<Id, Visit>([SELECT Id, Name, OwnerId, Owner.Name, Account.Name, demo_p_Visit_Date__c,
                                                           demo_p_Submitted_On__c, demo_p_ESS_Status__c, demo_p_SAP_Log__c, RecordTypeId,
                                                           demo_p_Signature__c
                                                    FROM Visit WHERE Id IN :ids]);
        Map<Id, List<String>> notes = new Map<Id, List<String>>();
        Set<Id> existing = withCurrentPdf(visits.values());
        // 1. render (callouts) before any DML
        Map<Id, Blob> pdfs = new Map<Id, Blob>();
        for (Visit v : visits.values()) {
            notes.put(v.Id, new List<String>());
            if (!demo_p_Config.isEssVisit(v) || demo_p_EssService.OPEN.contains(v.demo_p_ESS_Status__c) || existing.contains(v.Id)) continue;
            try {
                pdfs.put(v.Id, render(v.Id));
            } catch (Exception e) {
                notes.get(v.Id).add('ESS PDF not created (' + e.getMessage().left(80) + ')');
            }
        }
        if (pdfs.isEmpty() && !hasNotes(notes) && existing.isEmpty()) return;

        // 2. save to the visit's Files
        List<ContentVersion> cvs = new List<ContentVersion>();
        for (Id vId : pdfs.keySet()) {
            Visit v = visits.get(vId);
            String title = fileTitle(v);
            cvs.add(new ContentVersion(Title = title, PathOnClient = title + '.pdf', VersionData = pdfs.get(vId),
                                       FirstPublishLocationId = vId, Description = 'demo_p ESS PDF'));
        }
        Map<Id, ContentVersion> saved = new Map<Id, ContentVersion>();
        if (!cvs.isEmpty()) {
            List<Database.SaveResult> res = Database.insert(cvs, false);
            for (Integer i = 0; i < res.size(); i++) {
                Id vId = cvs[i].FirstPublishLocationId;
                if (res[i].isSuccess()) {
                    saved.put(vId, cvs[i]);
                    pdfsSaved++;
                    notes.get(vId).add('ESS PDF saved to Files — ' + cvs[i].PathOnClient);
                } else {
                    notes.get(vId).add('ESS PDF not saved (' + res[i].getErrors()[0].getMessage().left(80) + ')');
                }
            }
        }

        // 3. email the PDF to the owner and the co-owners; deliverability may be off, so failures are only logged
        if (!saved.isEmpty()) emailPdfs(visits, saved, notes);

        // 4. the PDF of this submission exists (saved now, or by an earlier run): remove the signature image
        Set<Id> withPdf = new Set<Id>(saved.keySet());
        for (Id vId : existing) if (demo_p_Config.isEssVisit(visits.get(vId)) && !demo_p_EssService.OPEN.contains(visits.get(vId).demo_p_ESS_Status__c)) withPdf.add(vId);
        deleteSignatureFiles(withPdf, notes);

        // 5. outcome lines on the SAP panel and the cleared signature PNG (the visit is locked for reps after submit, hence the bypass)
        List<Visit> upd = new List<Visit>();
        for (Visit v : visits.values()) {
            Boolean clearSig = withPdf.contains(v.Id) && v.demo_p_Signature__c != null;
            if (notes.get(v.Id).isEmpty() && !clearSig) continue;
            Visit u = new Visit(Id = v.Id);
            if (!notes.get(v.Id).isEmpty()) u.demo_p_SAP_Log__c = demo_p_EssService.appendSap(v.demo_p_SAP_Log__c, notes.get(v.Id));
            if (clearSig) u.demo_p_Signature__c = null;
            upd.add(u);
        }
        try {
            demo_p_EssLock.withBypass(upd);
        } catch (Exception e) {
            System.debug(LoggingLevel.WARN, 'demo_p ESS PDF log not written: ' + e.getMessage() + ' ' + notes);
        }
    }

    /**
     * A reopened ESS (status back to New / Incomplete from a submitted status: Back Office or an admin editing the status;
     * the app has no reopen button) must not carry the old signature to the next submit: before update, the four signature
     * fields are cleared, so the next PDF says "Not signed" unless the rep signs again.
     */
    public static void clearSignatureOnReopen(List<Visit> visits, Map<Id, Visit> olds) {
        for (Visit v : visits) {
            if (!reopened(v, olds)) continue;
            v.demo_p_Signature__c = null;
            v.demo_p_Signed_By__c = null;
            v.demo_p_Signer_Title__c = null;
            v.demo_p_Signed_On__c = null;
        }
    }

    /** After update: hard-deletes a reopened ESS's leftover signature files. Never throws (a failure is only logged). */
    public static void deleteSignaturesOnReopen(List<Visit> visits, Map<Id, Visit> olds) {
        Map<Id, List<String>> notes = new Map<Id, List<String>>();
        for (Visit v : visits) if (reopened(v, olds)) notes.put(v.Id, new List<String>());
        if (notes.isEmpty()) return;
        deleteSignatureFiles(notes.keySet(), notes);
        for (Id vId : notes.keySet()) {
            if (!notes.get(vId).isEmpty()) System.debug(LoggingLevel.WARN, 'demo_p reopened ESS ' + vId + ': ' + String.join(notes.get(vId), ' | '));
        }
    }

    @TestVisible static Boolean reopened(Visit v, Map<Id, Visit> olds) {
        Visit o = olds == null ? null : olds.get(v.Id);
        return o != null && String.isNotBlank(o.demo_p_ESS_Status__c) && !demo_p_EssService.OPEN.contains(o.demo_p_ESS_Status__c)
            && demo_p_EssService.OPEN.contains(v.demo_p_ESS_Status__c);
    }

    /**
     * Hard-deletes the signature PNG files on these visits (they are in the PDF now): delete, then out of the Recycle Bin.
     * A failure is a note for the SAP panel; never throws.
     */
    @TestVisible static void deleteSignatureFiles(Set<Id> visitIds, Map<Id, List<String>> notes) {
        if (visitIds.isEmpty()) return;
        try {
            Map<Id, Id> visitByDoc = new Map<Id, Id>();
            for (ContentDocumentLink l : [SELECT ContentDocumentId, LinkedEntityId, ContentDocument.Title, ContentDocument.FileExtension
                                          FROM ContentDocumentLink WHERE LinkedEntityId IN :visitIds]) {
                if (l.ContentDocument.Title != null && l.ContentDocument.Title.startsWith(SIG_TITLE_PREFIX) && l.ContentDocument.FileExtension == 'png') {
                    visitByDoc.put(l.ContentDocumentId, l.LinkedEntityId);
                }
            }
            if (visitByDoc.isEmpty()) return;
            List<Id> docs = new List<Id>(visitByDoc.keySet());
            List<Database.DeleteResult> res = Database.delete(docs, false);
            List<Id> deleted = new List<Id>();
            for (Integer i = 0; i < res.size(); i++) {
                if (res[i].isSuccess()) deleted.add(docs[i]);
                else notes.get(visitByDoc.get(docs[i])).add('Signature file not deleted (' + res[i].getErrors()[0].getMessage().left(80) + ')');
            }
            emptyRecycleBin(deleted, visitByDoc, notes);
        } catch (Exception e) {
            for (Id vId : visitIds) notes.get(vId).add('Signature file not deleted (' + e.getMessage().left(80) + ')');
        }
    }

    /** Hard delete: the deleted signature files out of the Recycle Bin. A failure is a note; never throws. */
    static void emptyRecycleBin(List<Id> docs, Map<Id, Id> visitByDoc, Map<Id, List<String>> notes) {
        if (docs.isEmpty()) return;
        try {
            List<Database.EmptyRecycleBinResult> res = Database.emptyRecycleBin(docs);
            for (Integer i = 0; i < res.size(); i++) {
                if (res[i].isSuccess()) signaturesPurged++;
                else notes.get(visitByDoc.get(docs[i])).add('Signature file not removed from the Recycle Bin (' + res[i].getErrors()[0].getMessage().left(80) + ')');
            }
        } catch (Exception e) {
            Set<Id> vIds = new Set<Id>();
            for (Id d : docs) vIds.add(visitByDoc.get(d));
            for (Id vId : vIds) notes.get(vId).add('Signature file not removed from the Recycle Bin (' + e.getMessage().left(80) + ')');
        }
    }

    static Boolean hasNotes(Map<Id, List<String>> notes) {
        for (List<String> n : notes.values()) if (!n.isEmpty()) return true;
        return false;
    }

    /** getContent* returns no real PDF in tests. */
    @TestVisible static Blob render(Id visitId) {
        if (Test.isRunningTest() && failRenderForTest) throw new demo_p_Config.DemoException('render failed (test)');
        if (Test.isRunningTest()) return Blob.valueOf('%PDF-1.4 demo_p test');
        PageReference p = Page.demo_p_EssPdf;
        p.getParameters().put('id', visitId);
        return p.getContentAsPDF();
    }

    /** ESS-<number>_<hospital>_<visit date>; characters that file systems reject are dropped. */
    public static String fileTitle(Visit v) {
        String hospital = (v.Account == null || v.Account.Name == null ? 'Hospital' : v.Account.Name).replaceAll('[\\\\/:*?"<>|]', '').normalizeSpace();
        String day = v.demo_p_Visit_Date__c == null ? '' : '_' + Datetime.newInstanceGmt(v.demo_p_Visit_Date__c, Time.newInstance(0, 0, 0, 0)).formatGmt('yyyy-MM-dd');
        return (TITLE_PREFIX + v.Name + '_' + hospital + day).left(250);
    }

    /** Submitted On, cut to the second (CreatedDate has no milliseconds). */
    public static Datetime since(Datetime submittedOn) {
        return submittedOn == null ? null : Datetime.newInstance(submittedOn.getTime() - Math.mod(submittedOn.getTime(), 1000L));
    }

    /** Visits that already have the PDF of their current submission. */
    static Set<Id> withCurrentPdf(List<Visit> visits) {
        Map<Id, Visit> byId = new Map<Id, Visit>(visits);
        Set<Id> out = new Set<Id>();
        if (byId.isEmpty()) return out;
        for (ContentDocumentLink l : [SELECT LinkedEntityId, ContentDocument.Title, ContentDocument.CreatedDate, ContentDocument.FileExtension
                                      FROM ContentDocumentLink WHERE LinkedEntityId IN :byId.keySet()]) {
            if (isCurrentPdf(l, byId.get(l.LinkedEntityId).demo_p_Submitted_On__c)) out.add(l.LinkedEntityId);
        }
        return out;
    }

    public static Boolean isCurrentPdf(ContentDocumentLink l, Datetime submittedOn) {
        Datetime from0 = since(submittedOn);
        return l.ContentDocument.Title != null && l.ContentDocument.Title.startsWith(TITLE_PREFIX) && l.ContentDocument.FileExtension == 'pdf'
            && (from0 == null || l.ContentDocument.CreatedDate >= from0);
    }

    static void emailPdfs(Map<Id, Visit> visits, Map<Id, ContentVersion> saved, Map<Id, List<String>> notes) {
        Map<Id, Set<Id>> recipients = new Map<Id, Set<Id>>();
        Set<Id> userIds = new Set<Id>();
        for (Id vId : saved.keySet()) {
            recipients.put(vId, new Set<Id>{ visits.get(vId).OwnerId });
            userIds.add(visits.get(vId).OwnerId);
        }
        for (demo_p_ESS_Co_Owner__c c : [SELECT demo_p_Visit__c, demo_p_User__c FROM demo_p_ESS_Co_Owner__c WHERE demo_p_Visit__c IN :saved.keySet() AND demo_p_User__c != null]) {
            recipients.get(c.demo_p_Visit__c).add(c.demo_p_User__c);
            userIds.add(c.demo_p_User__c);
        }
        Map<Id, User> active = new Map<Id, User>([SELECT Id FROM User WHERE Id IN :userIds AND IsActive = true]);
        List<Messaging.SingleEmailMessage> mails = new List<Messaging.SingleEmailMessage>();
        List<Id> mailVisit = new List<Id>();
        List<Integer> mailCount = new List<Integer>();
        for (Id vId : saved.keySet()) {
            List<String> to = new List<String>();
            for (Id u : recipients.get(vId)) if (active.containsKey(u)) to.add(u);
            if (to.isEmpty()) { notes.get(vId).add('ESS PDF not emailed (no active recipient)'); continue; }
            Visit v = visits.get(vId);
            ContentVersion cv = saved.get(vId);
            Messaging.EmailFileAttachment att = new Messaging.EmailFileAttachment();
            att.setFileName(cv.PathOnClient);
            att.setContentType('application/pdf');
            att.setBody(cv.VersionData);
            Messaging.SingleEmailMessage m = new Messaging.SingleEmailMessage();
            m.setToAddresses(to); // user Ids: the owner (rep) and the co-owners
            m.setSaveAsActivity(false);
            m.setSubject('ESS ' + v.Name + ' submitted — ' + v.Account.Name);
            m.setPlainTextBody(String.join(new List<String>{
                v.Owner.Name + ' submitted ESS ' + v.Name + ' at ' + v.Account.Name + ' (visit date ' + demo_p_EssPdfController.day(v.demo_p_Visit_Date__c) + ').',
                '',
                'The ESS PDF is attached. It is also saved in Files on the ESS:',
                URL.getOrgDomainUrl().toExternalForm() + '/' + v.Id }, '\n'));
            m.setFileAttachments(new List<Messaging.EmailFileAttachment>{ att });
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
                    notes.get(mailVisit[i]).add('ESS PDF emailed to ' + mailCount[i] + (mailCount[i] == 1 ? ' person' : ' people'));
                    ContentVersion cv = saved.get(mailVisit[i]);
                    logs.add(new demo_p_EmailLog.Entry(mailVisit[i], mails[i]).withFile(null, cv.PathOnClient, cv.VersionData));
                } else {
                    notes.get(mailVisit[i]).add('ESS PDF email not sent (' + res[i].getErrors()[0].getMessage().left(80) + ')');
                }
            }
        } catch (Exception e) {
            for (Id vId : mailVisit) notes.get(vId).add('ESS PDF email not sent (' + e.getMessage().left(80) + ')');
        }
        // the sent email on the ESS's Activity timeline, with the PDF (demo_p_EmailLog); failures only add a log line
        if (!logs.isEmpty()) {
            Map<Id, Id> docByCv = new Map<Id, Id>();
            for (ContentVersion cv : [SELECT Id, ContentDocumentId FROM ContentVersion WHERE Id IN :new Map<Id, ContentVersion>(saved.values()).keySet()]) {
                docByCv.put(cv.Id, cv.ContentDocumentId);
            }
            for (demo_p_EmailLog.Entry l : logs) l.contentDocumentId = docByCv.get(saved.get(l.relatedToId).Id);
            demo_p_EmailLog.addNotes(notes, demo_p_EmailLog.log(logs));
        }
    }
}

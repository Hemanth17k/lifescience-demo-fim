// demo_p: backfill for "ESS signature image removed after the PDF" (04_ESS §4.15). Run AFTER the release that ships it.
// For every submitted ESS (status not New / Incomplete) that already has the ESS PDF of its current submission
// (demo_p_EssPdfJob.isCurrentPdf): hard-deletes its Signature_ESS-*.png file(s) (delete, then out of the Recycle Bin)
// and clears demo_p_Signature__c. Signed By / Signer Title / Signed On stay. ESSs without their PDF are left alone
// (the signature is still needed for the PDF).
// DRY_RUN = true only prints what it would do. Set it to false to do it; then it prints what it did.
// Idempotent: a second run finds nothing to do.
// Run: sf apex run -o Demo -f demo_p_deploy/purge_old_signatures.apex
Boolean DRY_RUN = true;

List<Visit> submitted = new List<Visit>();
for (Visit v : [SELECT Id, Name, RecordTypeId, demo_p_ESS_Status__c, demo_p_Submitted_On__c, demo_p_Signature__c
                FROM Visit WHERE demo_p_ESS_Status__c != null AND demo_p_ESS_Status__c NOT IN ('New', 'Incomplete')]) {
    if (demo_p_Config.isEssVisit(v)) submitted.add(v);
}
Map<Id, Visit> byId = new Map<Id, Visit>(submitted);
Set<Id> withPdf = new Set<Id>();
Map<Id, Id> visitByDoc = new Map<Id, Id>();
Map<Id, String> docTitle = new Map<Id, String>();
if (!byId.isEmpty()) {
    for (ContentDocumentLink l : [SELECT LinkedEntityId, ContentDocumentId, ContentDocument.Title, ContentDocument.FileExtension, ContentDocument.CreatedDate
                                  FROM ContentDocumentLink WHERE LinkedEntityId IN :byId.keySet()]) {
        if (demo_p_EssPdfJob.isCurrentPdf(l, byId.get(l.LinkedEntityId).demo_p_Submitted_On__c)) withPdf.add(l.LinkedEntityId);
        if (l.ContentDocument.Title != null && l.ContentDocument.Title.startsWith(demo_p_EssPdfJob.SIG_TITLE_PREFIX) && l.ContentDocument.FileExtension == 'png') {
            visitByDoc.put(l.ContentDocumentId, l.LinkedEntityId);
            docTitle.put(l.ContentDocumentId, l.ContentDocument.Title);
        }
    }
}

List<Id> docs = new List<Id>();
List<Visit> clear = new List<Visit>();
List<String> plan = new List<String>();
for (Id d : visitByDoc.keySet()) {
    if (!withPdf.contains(visitByDoc.get(d))) continue;
    docs.add(d);
    plan.add(byId.get(visitByDoc.get(d)).Name + ': delete file ' + docTitle.get(d) + ' (' + d + ')');
}
for (Id vId : withPdf) {
    if (byId.get(vId).demo_p_Signature__c != null) {
        clear.add(new Visit(Id = vId, demo_p_Signature__c = null));
        plan.add(byId.get(vId).Name + ': clear demo_p_Signature__c');
    }
}
Integer skipped = 0;
for (Visit v : submitted) if (!withPdf.contains(v.Id) && (v.demo_p_Signature__c != null || visitByDoc.values().contains(v.Id))) skipped++;
System.debug('demo_p purge_old_signatures ' + (DRY_RUN ? 'DRY RUN' : 'RUN') + ': ' + submitted.size() + ' submitted ESS, '
    + withPdf.size() + ' with their PDF; ' + docs.size() + ' signature file(s) to delete, ' + clear.size() + ' signature field(s) to clear; '
    + skipped + ' signed ESS without their PDF left alone');
for (String p : plan) System.debug('demo_p ' + (DRY_RUN ? 'would ' : '') + p);

if (!DRY_RUN) {
    Integer deleted = 0, purged = 0, cleared = 0;
    List<Id> done = new List<Id>();
    List<Database.DeleteResult> dr = docs.isEmpty() ? new List<Database.DeleteResult>() : Database.delete(docs, false);
    for (Integer i = 0; i < dr.size(); i++) {
        if (dr[i].isSuccess()) { deleted++; done.add(docs[i]); }
        else System.debug('demo_p NOT deleted ' + docs[i] + ': ' + dr[i].getErrors()[0].getMessage());
    }
    if (!done.isEmpty()) {
        List<Database.EmptyRecycleBinResult> er = Database.emptyRecycleBin(done);
        for (Integer i = 0; i < er.size(); i++) {
            if (er[i].isSuccess()) purged++;
            else System.debug('demo_p NOT removed from the Recycle Bin ' + done[i] + ': ' + er[i].getErrors()[0].getMessage());
        }
    }
    if (!clear.isEmpty()) {
        demo_p_EssLock.withBypass(clear); // submitted ESSs are locked; status unchanged, so no other trigger work
        cleared = clear.size();
    }
    System.debug('demo_p purge_old_signatures DONE: ' + deleted + ' file(s) deleted, ' + purged + ' removed from the Recycle Bin, '
        + cleared + ' signature field(s) cleared');
}

/**
 * demo_p lightweight FIM demo, Stage 6 §6.8: the Audit Report PDF (page controller, job, submit email, new version on
 * reconcile) and the Activity-timeline log of the demo's emails (audit submit, ESS PDF, ESS AD approval: demo_p_EmailLog).
 * getContentAsPDF returns no real PDF in tests, so demo_p_AuditPdfJob.render uses a dummy blob there.
 * Email sends depend on the org's deliverability: where a send is reported as failed, its log is not asserted
 * (as demo_p_EssPdfTest); the logging itself is asserted directly in emailLogWritesMessageTaskAndRelations.
 */
@IsTest
private class demo_p_AuditPdfTest {
    @TestSetup
    static void setup() {
        System.runAs(new User(Id = UserInfo.getUserId())) { demo_p_SeedService.seedUsers(); }
        demo_p_SeedService.seedData();
    }

    static User u(String alias) { return [SELECT Id, Name, Email FROM User WHERE Alias = :alias AND Username LIKE '%.demo_p@fimdemo-%']; }
    static Id loc(String name) { return [SELECT Id FROM Location WHERE Name = :name].Id; }
    static Id prod(String catalog) { return [SELECT Id FROM Product2 WHERE demo_p_Catalog_Number__c = :catalog].Id; }
    static Id hosp(String code) { return [SELECT Id FROM Account WHERE demo_p_Hospital_Code__c = :code].Id; }
    static Integer n = 0;

    static demo_p_Scan_Line__c scan(Id visitId, String catalog, String lot, String serial, Integer qty, Date expiry) {
        n++;
        return new demo_p_Scan_Line__c(demo_p_Visit__c = visitId, demo_p_Product__c = catalog == null ? null : prod(catalog),
            demo_p_Lot_Number__c = lot, demo_p_Serial_Number__c = serial, demo_p_Quantity__c = qty, demo_p_Expiration_Date__c = expiry,
            demo_p_Capture_Method__c = 'Scanner', demo_p_Client_Key__c = 'apdf-' + n + '-' + Crypto.getRandomInteger());
    }

    static OrderItem essLine(Id orderId, String catalog, String lot, String serial, String reason, Boolean replenish) {
        PricebookEntry e = [SELECT Id, UnitPrice FROM PricebookEntry WHERE Product2.demo_p_Catalog_Number__c = :catalog AND Pricebook2Id = :Test.getStandardPricebookId()];
        n++;
        return new OrderItem(OrderId = orderId, PricebookEntryId = e.Id, Quantity = 1, UnitPrice = e.UnitPrice, demo_p_Lot_Number__c = lot,
                             demo_p_Serial_Number__c = serial, demo_p_Reason__c = reason, demo_p_Replenish__c = replenish,
                             demo_p_Client_Key__c = 'apdf-ess-' + n + '-' + Crypto.getRandomInteger());
    }

    /**
     * The ESS's Draft Order: made in the create request, or (where the Order is made by a job right after the create)
     * made here the same way, so this test doesn't depend on when the Order is created.
     */
    static Id essOrder(Id visitId) {
        Visit v = [SELECT Id, OwnerId, AccountId, demo_p_Order__c FROM Visit WHERE Id = :visitId];
        if (v.demo_p_Order__c != null) return v.demo_p_Order__c;
        Order o = new Order(AccountId = v.AccountId, EffectiveDate = Date.today(), Status = 'Draft', Pricebook2Id = Test.getStandardPricebookId(),
                            demo_p_Visit__c = v.Id, OwnerId = v.OwnerId);
        o.put('RecordTypeId', demo_p_Config.rtId('Order', 'demo_p_ESS'));
        if (Schema.SObjectType.Order.fields.getMap().containsKey('blng__billingdayofmonth__c')) o.put('blng__BillingDayOfMonth__c', '1');
        insert o;
        demo_p_EssLock.withBypass(new List<Visit>{ new Visit(Id = v.Id, demo_p_Order__c = o.Id) });
        return o.Id;
    }

    static List<ContentDocumentLink> pdfs(Id visitId) {
        List<ContentDocumentLink> out = new List<ContentDocumentLink>();
        for (ContentDocumentLink l : [SELECT ContentDocumentId, ContentDocument.Title, ContentDocument.FileExtension FROM ContentDocumentLink
                                      WHERE LinkedEntityId = :visitId]) {
            if (l.ContentDocument.FileExtension == 'pdf') out.add(l);
        }
        return out;
    }

    static List<EmailMessage> logged(Id visitId) {
        return [SELECT Id, Subject, TextBody, ToAddress, FromAddress, Status, Incoming, ActivityId FROM EmailMessage
                WHERE RelatedToId = :visitId ORDER BY CreatedDate, Id];
    }

    static Integer versions(Id docId) { return [SELECT COUNT() FROM ContentVersion WHERE ContentDocumentId = :docId]; }

    static demo_p_AuditPdfController page(Id visitId) {
        Test.setCurrentPage(Page.demo_p_AuditPdf);
        ApexPages.currentPage().getParameters().put('id', visitId);
        return new demo_p_AuditPdfController();
    }

    static String status(Id visitId) { return [SELECT demo_p_Audit_Status__c FROM Visit WHERE Id = :visitId].demo_p_Audit_Status__c; }

    /**
     * Back Office creates a Northgate consignment audit (stock: LASP2408 x2, SNCOIL0003, expired LMC2313). The TM counts
     * the coil, 1 of the 2 ASP units (missing 1), the expired MC021 lot, 2 units of a GS8F lot that isn't in stock
     * (extra 2, expiring in 30 days) and one unknown barcode (extra 1).
     */
    static Id northgateCounted(User tm, User bo) {
        Id visitId;
        System.runAs(bo) { visitId = demo_p_AuditCreateController.create(loc('Consignment - Northgate General'), Date.today().addDays(3), null); }
        System.runAs(tm) {
            insert new List<demo_p_Scan_Line__c>{
                scan(visitId, 'DP-COIL3', null, 'SNCOIL0003', 1, Date.today().addDays(120)),
                scan(visitId, 'DP-ASP6F', 'LASP2408', null, 1, Date.today().addDays(270)),
                scan(visitId, 'DP-MC021', 'LMC2313', null, 1, Date.today().addDays(-45)),
                scan(visitId, 'DP-GS8F', 'LGS9999', null, 1, Date.today().addDays(30)),
                scan(visitId, 'DP-GS8F', 'LGS9999', null, 1, Date.today().addDays(30)),
                scan(visitId, null, 'RAWCODE123', null, 1, null) };
        }
        return visitId;
    }

    static Map<String, demo_p_Scan_Line__c> tallyByIdent(Id visitId) {
        Map<String, demo_p_Scan_Line__c> m = new Map<String, demo_p_Scan_Line__c>();
        for (demo_p_Scan_Line__c t : [SELECT Id, demo_p_Lot_Number__c, demo_p_Serial_Number__c FROM demo_p_Scan_Line__c
                                      WHERE demo_p_Visit__c = :visitId AND demo_p_Row_Type__c = 'Tally']) {
            m.put(String.isNotBlank(t.demo_p_Serial_Number__c) ? t.demo_p_Serial_Number__c : t.demo_p_Lot_Number__c, t);
        }
        return m;
    }

    static demo_p_AuditTallyController.ReconChange recon(Id rowId, Integer value) {
        demo_p_AuditTallyController.ReconChange c = new demo_p_AuditTallyController.ReconChange();
        c.id = rowId;
        c.recon = value;
        return c;
    }

    /** The office balances the three lines that differ: Completed. */
    static void reconcileNorthgate(User bo, Id visitId) {
        Map<String, demo_p_Scan_Line__c> t = tallyByIdent(visitId);
        System.runAs(bo) {
            demo_p_AuditTallyController.Tally after = demo_p_AuditTallyController.saveAndRun(visitId, new List<demo_p_AuditTallyController.ReconChange>{
                recon(t.get('LASP2408').Id, 1), recon(t.get('LGS9999').Id, -2), recon(t.get('RAWCODE123').Id, -1) });
            System.assertEquals('Completed', after.status);
        }
    }

    @IsTest
    static void submitSavesPdfAndEmailsRepAndCreator() {
        User tm = u('dptm'), bo = u('dpbo');
        Id visitId = northgateCounted(tm, bo);
        Test.startTest();
        System.runAs(tm) { update new Visit(Id = visitId, demo_p_Audit_Status__c = 'Submitted'); }
        Test.stopTest(); // demo_p_AuditPdfJob runs as the rep

        Visit v = [SELECT Name, demo_p_Audit_Status__c, CreatedById FROM Visit WHERE Id = :visitId];
        System.assertEquals('Discrepancy', v.demo_p_Audit_Status__c);
        System.assertEquals(bo.Id, v.CreatedById, 'Back Office created the audit (Create Audit action)');
        List<ContentDocumentLink> files = pdfs(visitId);
        System.assertEquals(1, files.size(), 'one audit PDF in Files on the audit');
        System.assert(files[0].ContentDocument.Title.startsWith('Audit-' + v.Name + '_Consignment - Northgate General_'), files[0].ContentDocument.Title);
        Id docId = files[0].ContentDocumentId;
        ContentVersion cv = [SELECT PathOnClient, CreatedById FROM ContentVersion WHERE ContentDocumentId = :docId];
        System.assertEquals(tm.Id, cv.CreatedById, 'the job runs as the submitting rep');
        System.assert(cv.PathOnClient.endsWith('.pdf'));
        System.assertEquals('C', [SELECT ShareType FROM ContentDocumentLink WHERE ContentDocumentId = :docId AND LinkedEntityId = :bo.Id].ShareType,
            'the office (demo_p_Recon) is Collaborator, so its reconcile can add a version');

        // the email to the rep and the creator, logged on the audit's Activity timeline
        List<EmailMessage> ems = logged(visitId);
        if (demo_p_AuditPdfJob.emailsSent > 0 || !ems.isEmpty()) {
            System.assertEquals(1, ems.size(), 'one email logged: ' + demo_p_AuditPdfJob.lastNotes);
            EmailMessage em = ems[0];
            System.assertEquals('Audit ' + v.Name + ' submitted — Consignment - Northgate General', em.Subject);
            System.assert(em.TextBody.startsWith(tm.Name + ' submitted audit ' + v.Name + ' for Consignment - Northgate General (Northgate General) on '), em.TextBody);
            System.assert(em.TextBody.contains('Result: Discrepancy — 1 missing, 3 extra'), em.TextBody);
            System.assert(em.TextBody.contains('Expiry: 1 expired, 1 expiring within 90 days'), em.TextBody);
            System.assert(em.TextBody.contains('The audit report PDF is saved in Files on the audit:'), em.TextBody);
            System.assert(em.TextBody.contains(URL.getOrgDomainUrl().toExternalForm() + '/' + visitId), em.TextBody);
            System.assertEquals('3', em.Status, 'Sent');
            System.assert(!em.Incoming);
            System.assertNotEquals(null, em.ActivityId, 'Salesforce adds the Email task behind it');
            Set<Id> to = new Set<Id>();
            for (EmailMessageRelation r : [SELECT RelationId FROM EmailMessageRelation WHERE EmailMessageId = :em.Id AND RelationType = 'ToAddress' AND RelationId != null]) to.add(r.RelationId);
            System.assertEquals(new Set<Id>{ tm.Id, bo.Id }, to, 'rep + the Back Office user who created the audit');
            System.assertEquals(0, [SELECT COUNT() FROM Attachment WHERE ParentId = :em.Id], 'the audit email has no attachment');
        }

        // what the PDF shows
        System.runAs(tm) {
            demo_p_AuditPdfController c = page(visitId);
            System.assert(c.found);
            System.assertEquals('Demo', c.company);
            System.assertEquals(v.Name, c.auditNumber);
            System.assertEquals('Northgate General', c.accountName);
            System.assertEquals('Consignment - Northgate General', c.locationName);
            System.assertEquals('Consignment', c.auditType);
            System.assertEquals('Submitted', c.status, 'the PDF shows Submitted; the result is in the email');
            System.assertEquals('Discrepancy', c.auditStatus);
            System.assert(Pattern.matches('\\d{4}-Q[1-4]', c.quarter), c.quarter);
            System.assert(Pattern.matches('\\d{2}/\\d{2}/\\d{4}', c.submittedOn), c.submittedOn);
            System.assert(!c.reconciled);
            System.assertEquals(tm.Name, c.primaryOwner);

            // Audit details: stock at submit and counted items together (missing and extra both show), unknown barcodes last
            System.assertEquals(5, c.details.size(), 'LASP2408, SNCOIL0003, LMC2313 (stock), LGS9999 (extra), RAWCODE123 (unknown)');
            Map<String, demo_p_AuditPdfController.DetailRow> det = new Map<String, demo_p_AuditPdfController.DetailRow>();
            for (demo_p_AuditPdfController.DetailRow r : c.details) det.put(r.lotOrSerial, r);
            System.assertEquals(2, det.get('LASP2408').expected, 'missing: 2 expected');
            System.assertEquals(1, det.get('LASP2408').counted, '1 counted');
            System.assertEquals(0, det.get('LGS9999').expected, 'extra: not in stock');
            System.assertEquals(2, det.get('LGS9999').counted, 'two scans of one lot are one row');
            System.assertEquals('DP-GS8F', det.get('LGS9999').productCode);
            System.assertEquals(1, det.get('SNCOIL0003').expected);
            System.assertEquals(1, det.get('SNCOIL0003').counted);
            System.assertEquals(det.get('LMC2313').expected, det.get('LMC2313').counted);
            System.assertEquals('', det.get('LASP2408').recon, 'no Recon before the office reconciles');
            System.assert(!c.showRecon);
            System.assertEquals('Unknown product', c.details[4].product, 'unknown barcodes last');
            System.assertEquals('RAWCODE123', c.details[4].lotOrSerial, 'the scanned code');
            System.assertEquals('', c.details[4].productCode);
            System.assertEquals(0, c.details[4].expected);
            System.assertEquals(1, c.details[4].counted);
            System.assertEquals(1, c.missingUnits);
            System.assertEquals(3, c.extraUnits);

            // Expiration: stock at submit (expired LMC2313) + counted items with an expiry (LGS9999 in 30 days)
            System.assertEquals(2, c.expiryRows.size(), 'LASP2408 (270 days) and the coil (120 days) are outside 90 days');
            System.assertEquals('LMC2313', c.expiryRows[0].lotOrSerial, 'earliest first');
            System.assertEquals('Expired', c.expiryRows[0].status);
            System.assertEquals('DP-MC021', c.expiryRows[0].productCode);
            System.assertEquals('LGS9999', c.expiryRows[1].lotOrSerial);
            System.assertEquals('Expires within 90 days', c.expiryRows[1].status);
            System.assertEquals(1, c.expiredCount);
            System.assertEquals(1, c.expiringCount);
        }

        // idempotent: the job again for the same submission makes no second PDF and no second email
        Integer mails = logged(visitId).size();
        System.runAs(tm) { demo_p_AuditPdfJob.run(new Set<Id>{ visitId }, new Set<Id>()); }
        System.assertEquals(1, pdfs(visitId).size(), 'no second PDF');
        System.assertEquals(1, versions(docId));
        System.assertEquals(mails, logged(visitId).size(), 'no second email');
    }

    /**
     * Governor limits: creating the audit runs the other demos' Visit flows (about 45 SOQL in the test's own context), so
     * the submit, both jobs and the checks run between startTest and stopTest, in limits of their own. In the org each
     * job is a transaction of its own: the reconcile job is 5 SOQL + 1 DML (measured, test run of 2026-12-13).
     */
    @IsTest
    static void reconcileSavesNewVersionWithoutEmail() {
        User tm = u('dptm'), bo = u('dpbo');
        Id visitId = northgateCounted(tm, bo);
        Test.startTest();
        System.runAs(tm) { update new Visit(Id = visitId, demo_p_Audit_Status__c = 'Submitted'); }
        System.assertEquals('Discrepancy', status(visitId));
        System.runAs(tm) { demo_p_AuditPdfJob.run(new Set<Id>{ visitId }, new Set<Id>()); } // the submit job, as the rep
        System.assertEquals(1, pdfs(visitId).size());
        Id docId = pdfs(visitId)[0].ContentDocumentId;
        Integer mails = logged(visitId).size();

        reconcileNorthgate(bo, visitId); // Discrepancy -> Completed (queues the reconcile job)
        Integer q0 = Limits.getQueries();
        System.runAs(bo) { demo_p_AuditPdfJob.run(new Set<Id>(), new Set<Id>{ visitId }); } // the reconcile job, as the office user
        System.debug(LoggingLevel.INFO, 'demo_p reconcile job SOQL: ' + (Limits.getQueries() - q0));

        System.assertEquals('Completed', status(visitId));
        List<ContentDocumentLink> files = pdfs(visitId);
        System.assertEquals(1, files.size(), 'still one file');
        System.assertEquals(docId, files[0].ContentDocumentId);
        System.assertEquals(2, versions(docId), 'the reconciled report is a new version of the same file');
        ContentVersion latest = [SELECT CreatedById, ReasonForChange FROM ContentVersion WHERE ContentDocumentId = :docId AND IsLatest = true];
        System.assertEquals(bo.Id, latest.CreatedById, 'saved by the office user who reconciled');
        System.assert(latest.ReasonForChange.contains('Reconciled'), latest.ReasonForChange);
        System.assertEquals(mails, logged(visitId).size(), 'no second email');

        System.runAs(bo) {
            demo_p_AuditPdfController c = page(visitId);
            System.assertEquals('Submitted', c.status, 'still Submitted after the reconcile');
            System.assertEquals('Completed', c.auditStatus);
            System.assert(c.reconciled);
            System.assert(Pattern.matches('\\d{2}/\\d{2}/\\d{4}', c.reconciledOn), c.reconciledOn);
            System.assert(c.showRecon, 'Recon column after Counted');
            System.assertEquals(5, c.details.size(), 'the same rows as at submit');
            Map<String, demo_p_AuditPdfController.DetailRow> d = new Map<String, demo_p_AuditPdfController.DetailRow>();
            for (demo_p_AuditPdfController.DetailRow r : c.details) d.put(r.lotOrSerial, r);
            System.assertEquals('+1', d.get('LASP2408').recon);
            System.assertEquals(2, d.get('LASP2408').expected, 'Expected and Counted stay as counted');
            System.assertEquals(1, d.get('LASP2408').counted);
            System.assertEquals('-2', d.get('LGS9999').recon);
            System.assertEquals('-1', d.get('RAWCODE123').recon);
            System.assertEquals('', d.get('SNCOIL0003').recon, 'blank where the office changed nothing');
            System.assertEquals(0, c.missingUnits + c.extraUnits, 'final numbers');
        }
        Test.stopTest(); // the queued copies run: the submit job and the reconcile job find their work done

        // idempotent: the same reconciled state makes no third version, the queued copies made nothing either
        System.assertEquals(2, versions(docId));
        System.assertEquals(1, pdfs(visitId).size());
        System.assertEquals(mails, logged(visitId).size());
    }

    @IsTest
    static void reconcileByUserWithoutFileAccessKeepsTheReport() {
        User tm = u('dptm'), bo = u('dpbo'), ad = u('dpad');
        Id visitId = northgateCounted(tm, bo);
        Test.startTest(); // own limits for the submit, the jobs and the reconcile (see reconcileSavesNewVersionWithoutEmail)
        System.runAs(tm) { update new Visit(Id = visitId, demo_p_Audit_Status__c = 'Submitted'); }
        System.runAs(tm) { demo_p_AuditPdfJob.run(new Set<Id>{ visitId }, new Set<Id>()); }
        Id docId = pdfs(visitId)[0].ContentDocumentId;
        reconcileNorthgate(bo, visitId);
        // the AD sees the TM's audit (role hierarchy) but is only a Viewer of the file: a new version, or a file of its own
        System.runAs(ad) { demo_p_AuditPdfJob.run(new Set<Id>(), new Set<Id>{ visitId }); }
        Integer v = versions(docId), f = pdfs(visitId).size();
        System.assert((v == 2 && f == 1) || (v == 1 && f == 2), 'versions ' + v + ', files ' + f + ': ' + demo_p_AuditPdfJob.lastNotes);
        Test.stopTest(); // the queued copies (submit as the rep, reconcile as the office) find the report up to date
        System.assertEquals(v, versions(docId));
        System.assertEquals(f, pdfs(visitId).size());
    }

    @IsTest
    static void reconcileByUserWithoutFileAccessKeepsTheReport() {
        User tm = u('dptm'), bo = u('dpbo'), ad = u('dpad');
        Id visitId = northgateCounted(tm, bo);
        System.runAs(tm) { update new Visit(Id = visitId, demo_p_Audit_Status__c = 'Submitted'); }
        System.runAs(tm) { demo_p_AuditPdfJob.run(new Set<Id>{ visitId }, new Set<Id>()); }
        Id docId = pdfs(visitId)[0].ContentDocumentId;
        reconcileNorthgate(bo, visitId); // its queued job doesn't run outside start / stop test
        // the AD sees the TM's audit (role hierarchy) but is only a Viewer of the file: a new version, or a file of its own
        System.runAs(ad) { demo_p_AuditPdfJob.run(new Set<Id>(), new Set<Id>{ visitId }); }
        Integer v = versions(docId), f = pdfs(visitId).size();
        System.assert((v == 2 && f == 1) || (v == 1 && f == 2), 'versions ' + v + ', files ' + f + ': ' + demo_p_AuditPdfJob.lastNotes);
    }

    @IsTest
    static void trunkAllMatchNoExpiryOnePdf() {
        User cs = u('dpcs');
        Id trunk = loc('CS Trunk - Casey Shah');
        List<demo_p_Non_Serialized_Product__c> stock = [SELECT Id FROM demo_p_Non_Serialized_Product__c WHERE demo_p_Location__c = :trunk];
        for (demo_p_Non_Serialized_Product__c s : stock) s.demo_p_Expiration_Date__c = Date.today().addDays(400); // nothing expires within 90 days
        update stock;
        Id visitId = demo_p_AuditService.create(trunk, null, null, null); // created by the running admin (as the scenario job does)
        System.runAs(cs) {
            insert new List<demo_p_Scan_Line__c>{
                scan(visitId, 'DP-MC021', 'LMC2406', null, 2, null), scan(visitId, 'DP-THROMB', null, 'SNTH0002', 1, null),
                scan(visitId, 'DP-ASP6F', 'LASP2407', null, 2, null) };
            update new Visit(Id = visitId, demo_p_Audit_Status__c = 'Submitted');
        }
        System.assertEquals('Completed', status(visitId), 'a perfect count completes at submit');

        demo_p_AuditPdfController c;
        System.runAs(cs) { c = page(visitId); }
        System.assertEquals('—', c.accountName, 'trunk audits have no hospital');
        System.assert(!c.hasAccount);
        System.assertEquals('CS Trunk - Casey Shah', c.locationName);
        System.assertEquals('Trunk', c.auditType);
        System.assertEquals('Submitted', c.status);
        System.assertEquals('Completed', c.auditStatus);
        System.assertEquals(3, c.details.size(), 'the trunk stock, every row counted');
        for (demo_p_AuditPdfController.DetailRow r : c.details) System.assertEquals(r.expected, r.counted, r.lotOrSerial);
        System.assert(!c.showRecon);
        System.assertEquals(0, c.missingUnits + c.extraUnits);
        System.assertEquals(0, c.expiryRows.size(), 'No item is expired or expires in the next 90 days.');
        System.assertEquals(90, c.expiringDays);
        System.assert(!c.reconciled, 'completed at submit: nothing to reconcile');
        String body = demo_p_AuditPdfJob.body(c);
        System.assert(body.contains(' submitted audit ' + c.auditNumber + ' for CS Trunk - Casey Shah on '), body);
        System.assert(body.contains('\nResult: Completed — every line matches\nExpiry: none\n'), body);
        System.assertEquals('Audit ' + c.auditNumber + ' submitted — CS Trunk - Casey Shah', demo_p_AuditPdfJob.subject(c));

        // the rep and the user who created the audit (here the admin), active only, once each
        Visit v = [SELECT OwnerId, CreatedById FROM Visit WHERE Id = :visitId];
        System.assertEquals(new List<String>{ cs.Id, UserInfo.getUserId() }, demo_p_AuditPdfJob.recipients(v, new Set<Id>{ cs.Id, UserInfo.getUserId() }));
        System.assertEquals(new List<String>{ cs.Id }, demo_p_AuditPdfJob.recipients(v, new Set<Id>{ cs.Id }), 'inactive users are left out');
        Visit same = (Visit) JSON.deserialize('{"OwnerId":"' + cs.Id + '","CreatedById":"' + cs.Id + '"}', Visit.class);
        System.assertEquals(new List<String>{ cs.Id }, demo_p_AuditPdfJob.recipients(same, new Set<Id>{ cs.Id }), 'once each');

        // a reconcile run that finds no file (the submit's job failed) makes one, without email; then nothing more:
        // a Completed-at-submit audit has one PDF only
        System.runAs(cs) {
            demo_p_AuditPdfJob.run(new Set<Id>(), new Set<Id>{ visitId });
            demo_p_AuditPdfJob.run(new Set<Id>{ visitId }, new Set<Id>());
            demo_p_AuditPdfJob.run(new Set<Id>{ visitId }, new Set<Id>{ visitId });
        }
        System.assertEquals(1, pdfs(visitId).size());
        System.assertEquals(1, versions(pdfs(visitId)[0].ContentDocumentId));
        System.assertEquals(0, logged(visitId).size(), 'no email from a reconcile run');
    }

    @IsTest
    static void essEmailsAreLoggedOnTheActivityTimeline() {
        User tm = u('dptm'), ad = u('dpad');
        Id visitId;
        System.runAs(tm) { visitId = demo_p_EssCreateController.createEss(hosp('HOSP-A'), new List<Id>()); }
        Id orderId = essOrder(visitId);
        System.runAs(tm) {
            insert new List<OrderItem>{
                essLine(orderId, 'DP-ASP6F', 'LASP2401', null, 'Invoice at Best Price - Charge', false),
                essLine(orderId, 'DP-COIL3', null, 'SNCOIL0001', 'Evaluation - No Charge', true) }; // replenish + approval reason: AD email
        }
        Test.startTest();
        System.runAs(tm) { update new Visit(Id = visitId, demo_p_ESS_Status__c = 'Submitted'); } // AD approval email in this transaction
        Test.stopTest(); // the ESS PDF job (email with the PDF) as the rep

        Visit v = [SELECT Name, demo_p_SAP_Log__c FROM Visit WHERE Id = :visitId];
        String sap = v.demo_p_SAP_Log__c;
        System.assert(!sap.contains('not logged on the activity timeline'), sap);
        EmailMessage approval, pdfMail;
        for (EmailMessage em : logged(visitId)) {
            if (em.Subject.startsWith('ESS needs your approval')) approval = em;
            if (em.Subject.startsWith('ESS ' + v.Name + ' submitted')) pdfMail = em;
        }
        if (!sap.contains('Approval email not sent')) {
            System.assertNotEquals(null, approval, 'AD approval email logged: ' + sap);
            System.assert(approval.ToAddress.contains(ad.Email), approval.ToAddress);
            System.assertNotEquals(null, approval.ActivityId);
            Set<Id> to = new Set<Id>();
            for (EmailMessageRelation r : [SELECT RelationId FROM EmailMessageRelation WHERE EmailMessageId = :approval.Id AND RelationType = 'ToAddress' AND RelationId != null]) to.add(r.RelationId);
            System.assertEquals(new Set<Id>{ ad.Id }, to, 'the approver');
        }
        if (sap.contains('ESS PDF emailed to')) {
            System.assertNotEquals(null, pdfMail, 'ESS PDF email logged: ' + sap);
            System.assertEquals('3', pdfMail.Status);
            System.assert(pdfMail.TextBody.contains('The ESS PDF is attached.'), pdfMail.TextBody);
            Integer files = [SELECT COUNT() FROM Attachment WHERE ParentId = :pdfMail.Id] + [SELECT COUNT() FROM ContentDocumentLink WHERE LinkedEntityId = :pdfMail.Id];
            System.assert(files == 1 || sap.contains('PDF not attached'), 'the PDF shows on the logged email: ' + sap);
        }
    }

    @IsTest
    static void emailLogWritesMessageTaskAndRelations() {
        User tm = u('dptm'), bo = u('dpbo');
        Id auditId = demo_p_AuditService.create(loc('TM Trunk - Tara Mendez'), null, null, null);
        ContentVersion cv = new ContentVersion(Title = 'Audit-x', PathOnClient = 'Audit-x.pdf', VersionData = Blob.valueOf('%PDF-1.4 x'), FirstPublishLocationId = auditId);
        insert cv;
        Id docId = [SELECT ContentDocumentId FROM ContentVersion WHERE Id = :cv.Id].ContentDocumentId;
        Messaging.SingleEmailMessage m = new Messaging.SingleEmailMessage();
        m.setToAddresses(new List<String>{ tm.Id, bo.Id, 'office@example.com' });
        m.setSubject('Audit x submitted — TM Trunk');
        m.setPlainTextBody('Body text');

        Map<Id, List<String>> notes = demo_p_EmailLog.log(new List<demo_p_EmailLog.Entry>{
            new demo_p_EmailLog.Entry(auditId, m).withFile(docId, 'Audit-x.pdf', Blob.valueOf('%PDF-1.4 x')) });
        String noted = notes.containsKey(auditId) ? String.join(notes.get(auditId), '|') : '';
        EmailMessage em = [SELECT Id, Status, Incoming, Subject, TextBody, ToAddress, FromAddress, FromName, ActivityId, MessageDate
                           FROM EmailMessage WHERE RelatedToId = :auditId];
        System.assertEquals('3', em.Status);
        System.assert(!em.Incoming);
        System.assertEquals('Audit x submitted — TM Trunk', em.Subject);
        System.assertEquals('Body text', em.TextBody);
        System.assert(em.ToAddress.contains(tm.Email) && em.ToAddress.contains(bo.Email) && em.ToAddress.contains('office@example.com'), em.ToAddress);
        System.assertEquals(UserInfo.getUserEmail(), em.FromAddress);
        System.assertEquals(UserInfo.getName(), em.FromName);
        System.assertNotEquals(null, em.MessageDate);
        Task t = [SELECT WhatId, TaskSubtype FROM Task WHERE Id = :em.ActivityId];
        System.assertEquals(auditId, t.WhatId, 'on the audit\'s Activity timeline');
        System.assertEquals('Email', t.TaskSubtype);
        Map<String, Set<Id>> rel = new Map<String, Set<Id>>{ 'ToAddress' => new Set<Id>(), 'FromAddress' => new Set<Id>() };
        for (EmailMessageRelation r : [SELECT RelationId, RelationType FROM EmailMessageRelation WHERE EmailMessageId = :em.Id AND RelationId != null]) {
            if (rel.containsKey(r.RelationType)) rel.get(r.RelationType).add(r.RelationId);
        }
        System.assertEquals(new Set<Id>{ tm.Id, bo.Id }, rel.get('ToAddress'));
        System.assertEquals(new Set<Id>{ UserInfo.getUserId() }, rel.get('FromAddress'));
        Integer files = [SELECT COUNT() FROM Attachment WHERE ParentId = :em.Id] + [SELECT COUNT() FROM ContentDocumentLink WHERE LinkedEntityId = :em.Id];
        System.assertEquals(1, files, 'the PDF shows on the logged email (file link, or an Attachment where the link is refused): ' + noted);
        System.assert(!noted.contains('not logged'), noted);

        // no copy to attach: a refused link becomes a note; never an exception
        Messaging.SingleEmailMessage m2 = new Messaging.SingleEmailMessage();
        m2.setTargetObjectId(tm.Id);
        m2.setSubject('Second');
        m2.setPlainTextBody('Body');
        System.assertEquals(new List<Id>{ tm.Id }, demo_p_EmailLog.recipientIds(m2));
        Map<Id, List<String>> n2 = demo_p_EmailLog.log(new List<demo_p_EmailLog.Entry>{ new demo_p_EmailLog.Entry(auditId, m2).withFile(docId, 'Audit-x.pdf', null) });
        Id em2 = [SELECT Id FROM EmailMessage WHERE RelatedToId = :auditId AND Subject = 'Second'].Id;
        System.assert([SELECT COUNT() FROM ContentDocumentLink WHERE LinkedEntityId = :em2] == 1
            || (n2.containsKey(auditId) && n2.get(auditId)[0].contains('PDF not attached')), n2);

        // a record without activities: not logged, a note instead
        demo_p_Scan_Line__c row = scan(auditId, 'DP-ASP6F', 'LASP2401', null, 1, null);
        System.runAs(tm) { insert row; }
        Map<Id, List<String>> bad = demo_p_EmailLog.log(new List<demo_p_EmailLog.Entry>{ new demo_p_EmailLog.Entry(row.Id, m) });
        System.assert(bad.containsKey(row.Id) && bad.get(row.Id)[0].contains('not logged'), bad);

        // nothing to log
        System.assert(demo_p_EmailLog.log(null).isEmpty());
        System.assert(demo_p_EmailLog.log(new List<demo_p_EmailLog.Entry>{ new demo_p_EmailLog.Entry(auditId, null) }).isEmpty());
        Map<Id, List<String>> target = new Map<Id, List<String>>();
        demo_p_EmailLog.addNotes(target, bad);
        System.assertEquals(bad.get(row.Id), target.get(row.Id));
    }

    @IsTest
    static void helpersAndGuards() {
        System.assertEquals('+2', demo_p_AuditPdfController.signed(2));
        System.assertEquals('-1', demo_p_AuditPdfController.signed(-1));
        System.assertEquals('0', demo_p_AuditPdfController.signed(0));
        System.assertEquals('', demo_p_AuditPdfController.day(null));
        System.assertEquals('11/05/2028', demo_p_AuditPdfController.day(Date.newInstance(2028, 11, 5)));

        // Name is an auto number (not writable), so the in-memory visits come from JSON
        Visit fake = (Visit) JSON.deserialize('{"Name":"00000001","demo_p_Submitted_On__c":"2026-12-12T12:00:00.000+0000",'
            + '"Place":{"attributes":{"type":"Location"},"Name":"Trunk / A: B"}}', Visit.class);
        System.assert(demo_p_AuditPdfJob.fileTitle(fake).startsWith('Audit-00000001_Trunk A B_2026-12-1'), demo_p_AuditPdfJob.fileTitle(fake));
        System.assertEquals('Audit-00000002_Location', demo_p_AuditPdfJob.fileTitle((Visit) JSON.deserialize('{"Name":"00000002"}', Visit.class)));

        // the page: not an id / not an audit
        Test.setCurrentPage(Page.demo_p_AuditPdf);
        ApexPages.currentPage().getParameters().put('id', 'not-an-id');
        System.assert(!new demo_p_AuditPdfController().found);
        System.assert(!page(hosp('HOSP-A')).found);
        System.assert(!new demo_p_AuditPdfController((Id) null).found);

        // an open audit gets no PDF; the email text falls back to the status
        Id open = demo_p_AuditService.create(loc('ATM Trunk - Alex Turner'), null, null, null);
        demo_p_AuditPdfJob.run(new Set<Id>{ open }, new Set<Id>{ open });
        System.assertEquals(0, pdfs(open).size(), 'no PDF before submit');
        demo_p_AuditPdfController c = new demo_p_AuditPdfController(open);
        System.assert(c.found);
        System.assertEquals('—', c.submittedOn);
        System.assertEquals('New', c.status, 'not submitted: the record status');
        System.assertEquals(0, c.details.size(), 'no tally before submit');
        System.assert(demo_p_AuditPdfJob.body(c).contains('\nResult: New\n'), demo_p_AuditPdfJob.body(c));

        // queued once per transaction and kind (submit / reconcile)
        Test.startTest();
        demo_p_AuditPdfJob.enqueueSubmitted(new Set<Id>{ open });
        demo_p_AuditPdfJob.enqueueSubmitted(new Set<Id>{ open });
        demo_p_AuditPdfJob.enqueueReconciled(new Set<Id>{ open });
        demo_p_AuditPdfJob.enqueueReconciled(new Set<Id>{ open });
        System.assertEquals(2, Limits.getQueueableJobs(), 'one submit job and one reconcile job');
        Test.stopTest();
        System.assertEquals(0, pdfs(open).size());
    }
}

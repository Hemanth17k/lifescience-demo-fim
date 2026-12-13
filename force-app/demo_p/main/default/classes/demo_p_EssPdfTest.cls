/**
 * demo_p lightweight FIM demo, Stage 4 §4.10: ESS PDF after submit (job, page controller, View PDF lookup, context fields).
 * getContentAsPDF returns no real PDF in tests, so demo_p_EssPdfJob.render uses a dummy blob there.
 */
@IsTest
private class demo_p_EssPdfTest {
    // 60 x 20 PNG
    static final String PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAADwAAAAUCAIAAABeYcl+AAAAaklEQVR4nO3WwQ0AIAgDQPZfWn8kJiqiCCXaAew9iEA0TkHNxIyrX0Kj6UkNB9A39Vn0/VZwvVCGqV/tgNKrn0bQbxh+Hor5wDnM/d0f6pLeaSnY6r33sIk+7PQ50cdfmxv6eDQnJZojmivWYtCgQOQSnwAAAABJRU5ErkJggg==';

    @TestSetup
    static void setup() {
        System.runAs(new User(Id = UserInfo.getUserId())) { demo_p_SeedService.seedUsers(); }
        demo_p_SeedService.seedData();
    }

    static User u(String alias) { return [SELECT Id, Name FROM User WHERE Alias = :alias AND Username LIKE '%.demo_p@fimdemo-%']; }
    static Id hosp(String code) { return [SELECT Id FROM Account WHERE demo_p_Hospital_Code__c = :code].Id; }
    static Integer n = 0;
    static OrderItem line(Id orderId, String catalog, String lot, String reason) {
        PricebookEntry e = [SELECT Id, UnitPrice FROM PricebookEntry WHERE Product2.demo_p_Catalog_Number__c = :catalog AND Pricebook2Id = :Test.getStandardPricebookId()];
        n++;
        return new OrderItem(OrderId = orderId, PricebookEntryId = e.Id, Quantity = 1, UnitPrice = e.UnitPrice, demo_p_Lot_Number__c = lot,
                             demo_p_Reason__c = reason, demo_p_Replenish__c = false, demo_p_Client_Key__c = 'pdf-' + n + '-' + Crypto.getRandomInteger());
    }

    /** TM creates an ESS with CS as co-owner and adds 3 lines (two charge lines of one product, one no-charge line). */
    static Id openEss(User tm, User cs) {
        Id visitId;
        System.runAs(tm) {
            visitId = demo_p_EssCreateController.createEss(hosp('HOSP-A'), new List<Id>{ cs.Id });
            demo_p_EssService.ensureOrders(new Set<Id>{ visitId }); // demo_p_EssOrderJob's work, now (the Order comes after the create)
            Id orderId = [SELECT demo_p_Order__c FROM Visit WHERE Id = :visitId].demo_p_Order__c;
            insert new List<OrderItem>{
                line(orderId, 'DP-ASP6F', 'LASP2401', 'Invoice at Best Price - Charge'),
                line(orderId, 'DP-ASP6F', 'LASP2401', 'Invoice at Best Price - Charge'),
                line(orderId, 'DP-GS8F', 'ZZNOTINTRUNK', 'Evaluation - No Charge') };
        }
        return visitId;
    }

    static List<ContentDocumentLink> files(Id visitId, String ext) {
        List<ContentDocumentLink> out = new List<ContentDocumentLink>();
        for (ContentDocumentLink l : [SELECT ContentDocumentId, ContentDocument.Title, ContentDocument.FileExtension FROM ContentDocumentLink WHERE LinkedEntityId = :visitId]) {
            if (l.ContentDocument.FileExtension == ext) out.add(l);
        }
        return out;
    }
    static List<ContentDocumentLink> pdfs(Id visitId) { return files(visitId, 'pdf'); }
    static final String SIG_URL = '/sfc/servlet.shepherd/version/download/';

    @IsTest
    static void submitSavesAndEmailsOnePdf() {
        User tm = u('dptm'), cs = u('dpcs');
        Id visitId = openEss(tm, cs);
        Test.startTest();
        System.runAs(tm) {
            // the hub's one submit write: status + offline flag + signature
            update new Visit(Id = visitId, demo_p_ESS_Status__c = 'Submitted', demo_p_Submitted_Offline__c = false, demo_p_Signature__c = PNG,
                             demo_p_Signed_By__c = 'Dr. Jane Roe', demo_p_Signer_Title__c = 'Head of Cath Lab', demo_p_Signed_On__c = System.now());
        }
        Test.stopTest(); // runs demo_p_EssPdfJob as the TM

        List<ContentDocumentLink> files = pdfs(visitId);
        System.assertEquals(1, files.size(), 'one PDF on the visit');
        Visit v = [SELECT Name, demo_p_SAP_Log__c, demo_p_Submitted_On__c FROM Visit WHERE Id = :visitId];
        System.assert(files[0].ContentDocument.Title.startsWith('ESS-' + v.Name + '_'), files[0].ContentDocument.Title);
        System.assertEquals('pdf', files[0].ContentDocument.FileExtension);
        ContentVersion cv = [SELECT PathOnClient, CreatedById FROM ContentVersion WHERE ContentDocumentId = :files[0].ContentDocumentId];
        System.assert(cv.PathOnClient.endsWith('.pdf'));
        System.assertEquals(tm.Id, cv.CreatedById, 'the job runs as the submitting rep');
        System.assert(v.demo_p_SAP_Log__c.contains('ESS PDF saved to Files'), v.demo_p_SAP_Log__c);
        System.assert(v.demo_p_SAP_Log__c.contains('ESS PDF emailed to 2 people') || v.demo_p_SAP_Log__c.contains('ESS PDF email not sent'), v.demo_p_SAP_Log__c);

        // the signature PNG was a file on the visit for the PDF (data: URIs don't render in PDFs); once the PDF is saved the
        // file is deleted and the PNG cleared, the signer's name, title and date stay
        System.assertEquals(0, files(visitId, 'png').size(), 'signature file deleted after the PDF');
        Visit sv = [SELECT demo_p_Signature__c, demo_p_Signed_By__c, demo_p_Signer_Title__c, demo_p_Signed_On__c FROM Visit WHERE Id = :visitId];
        System.assertEquals(null, sv.demo_p_Signature__c, 'signature PNG cleared');
        System.assertEquals('Dr. Jane Roe', sv.demo_p_Signed_By__c);
        System.assertEquals('Head of Cath Lab', sv.demo_p_Signer_Title__c);
        System.assertNotEquals(null, sv.demo_p_Signed_On__c);
        System.assert(!v.demo_p_SAP_Log__c.contains('Signature file not deleted'), v.demo_p_SAP_Log__c);
        Test.setCurrentPage(Page.demo_p_EssPdf);
        ApexPages.currentPage().getParameters().put('id', visitId);
        System.runAs(tm) {
            demo_p_EssPdfController c = new demo_p_EssPdfController();
            System.assert(c.signed, 'a later render still shows who signed');
            System.assertEquals('Dr. Jane Roe', c.signerName);
            System.assertEquals('Head of Cath Lab', c.signerTitle);
            System.assertEquals(null, c.signatureSrc, 'no image');
            demo_p_EssController.Context ctx = demo_p_EssController.getEssContext(visitId);
            System.assertEquals('Dr. Jane Roe', ctx.signedBy, 'the Submit tab reads "Signed by ..."');
        }

        // View PDF lookup (online, as the rep)
        System.runAs(tm) {
            demo_p_EssController.PdfFile f = demo_p_EssController.getEssPdf(visitId);
            System.assertNotEquals(null, f);
            System.assertEquals(files[0].ContentDocumentId, f.documentId);
        }

        // idempotent: a second run for the same submission makes nothing
        demo_p_EssPdfJob.run(new Set<Id>{ visitId });
        System.assertEquals(1, pdfs(visitId).size(), 'no second PDF for the same submission');

        // resubmitted (new Submitted On): a new PDF
        demo_p_EssLock.withBypass(new List<Visit>{ new Visit(Id = visitId, demo_p_Submitted_On__c = System.now().addHours(1)) });
        System.runAs(tm) { System.assertEquals(null, demo_p_EssController.getEssPdf(visitId), 'the old PDF is not the current one'); }
        System.assertEquals(null, demo_p_EssPdfController.signatureVersionId(visitId, System.now().addHours(1)), 'an older signature file is not used');
        demo_p_EssPdfJob.run(new Set<Id>{ visitId });
        System.assertEquals(2, pdfs(visitId).size(), 'resubmit gets a new PDF');
    }

    /**
     * A submitted, signed ESS without the submit's own work (approval, billing, emails), so the setup stays far from the
     * SOQL limit: status straight to PO Pending with the bypass, and the signature file saved as the submit does (as the
     * rep, who then owns it). The submit path itself is covered by submitSavesAndEmailsOnePdf.
     */
    static Id signedSubmittedEss(User tm, User cs) {
        Id visitId = openEss(tm, cs);
        demo_p_EssLock.withBypass(new List<Visit>{ new Visit(Id = visitId, demo_p_ESS_Status__c = 'PO Pending', demo_p_Submitted_On__c = System.now(), demo_p_Signature__c = PNG,
            demo_p_Signed_By__c = 'Dr. Jane Roe', demo_p_Signer_Title__c = 'Head of Cath Lab', demo_p_Signed_On__c = System.now()) });
        System.runAs(tm) { demo_p_EssPdfJob.saveSignatures(new Set<Id>{ visitId }); }
        System.assertEquals(1, files(visitId, 'png').size());
        return visitId;
    }

    /** The signature is removed only after the PDF exists: a failed PDF keeps it, the retry renders it and then removes it. */
    @IsTest
    static void signatureKeptWhenThePdfFailsAndRemovedAfterTheRetry() {
        User tm = u('dptm'), cs = u('dpcs');
        Id visitId = signedSubmittedEss(tm, cs);
        Test.startTest(); // the job runs below in limits of their own
        demo_p_EssPdfJob.failRenderForTest = true;
        System.runAs(tm) { demo_p_EssPdfJob.run(new Set<Id>{ visitId }); } // the job, with a failing render
        Visit v = [SELECT demo_p_Signature__c, demo_p_SAP_Log__c FROM Visit WHERE Id = :visitId];
        System.assertEquals(0, pdfs(visitId).size());
        System.assert(v.demo_p_SAP_Log__c.contains('ESS PDF not created'), v.demo_p_SAP_Log__c);
        System.assertEquals(PNG, v.demo_p_Signature__c, 'no PDF: the signature stays');
        System.assertEquals(1, files(visitId, 'png').size(), 'and its file');

        // the retry renders it, then removes it (hard delete: also out of the Recycle Bin); a third run changes nothing
        // (in tests a purged file still shows with ALL ROWS, so the purge is checked through emptyRecycleBin's result;
        // in the org, ALL ROWS finds no Signature_ESS file after the purge)
        Id sigDoc = files(visitId, 'png')[0].ContentDocumentId;
        Integer purged = demo_p_EssPdfJob.signaturesPurged;
        demo_p_EssPdfJob.failRenderForTest = false;
        System.runAs(tm) { demo_p_EssPdfJob.run(new Set<Id>{ visitId }); }
        System.assertEquals(1, pdfs(visitId).size());
        System.assertEquals(0, files(visitId, 'png').size());
        Visit after = [SELECT demo_p_Signature__c, demo_p_Signed_By__c, demo_p_Signer_Title__c, demo_p_Signed_On__c, demo_p_SAP_Log__c FROM Visit WHERE Id = :visitId];
        System.assert(!after.demo_p_SAP_Log__c.contains('Signature file not'), after.demo_p_SAP_Log__c);
        System.assertEquals(0, [SELECT COUNT() FROM ContentDocument WHERE Id = :sigDoc AND IsDeleted = false ALL ROWS], 'deleted');
        System.assertEquals(purged + 1, demo_p_EssPdfJob.signaturesPurged, 'and purged from the Recycle Bin: ' + after.demo_p_SAP_Log__c);
        System.assertEquals(null, after.demo_p_Signature__c);
        System.assertEquals('Dr. Jane Roe', after.demo_p_Signed_By__c, 'name, title and date stay');
        System.assertEquals('Head of Cath Lab', after.demo_p_Signer_Title__c);
        System.assertNotEquals(null, after.demo_p_Signed_On__c);
        System.runAs(tm) { demo_p_EssPdfJob.run(new Set<Id>{ visitId }); }
        System.assertEquals(1, pdfs(visitId).size());
        Test.stopTest();
    }

    /** A signature left over from a failed clean-up is removed by the next run; a delete that fails is a note, never an exception. */
    @IsTest
    static void leftoverSignatureRemovedByTheNextRun() {
        User tm = u('dptm'), cs = u('dpcs');
        Id visitId = signedSubmittedEss(tm, cs);
        Test.startTest(); // own limits for the job runs
        System.runAs(tm) { demo_p_EssPdfJob.run(new Set<Id>{ visitId }); } // the PDF, then the signature is removed
        System.assertEquals(1, pdfs(visitId).size());
        System.assertEquals(0, files(visitId, 'png').size());

        // the signature comes back (a clean-up that failed): the next run, which finds the PDF, removes it
        demo_p_EssLock.withBypass(new List<Visit>{ new Visit(Id = visitId, demo_p_Signature__c = PNG) });
        System.runAs(tm) { demo_p_EssPdfJob.saveSignatures(new Set<Id>{ visitId }); }
        System.assertEquals(1, files(visitId, 'png').size());
        System.runAs(tm) { demo_p_EssPdfJob.run(new Set<Id>{ visitId }); }
        System.assertEquals(0, files(visitId, 'png').size());
        Visit after = [SELECT demo_p_Signature__c, demo_p_Signed_By__c FROM Visit WHERE Id = :visitId];
        System.assertEquals(null, after.demo_p_Signature__c);
        System.assertEquals('Dr. Jane Roe', after.demo_p_Signed_By__c);
        System.assertEquals(1, pdfs(visitId).size(), 'still one PDF');

        // nothing to delete: no note
        Map<Id, List<String>> notes = new Map<Id, List<String>>{ visitId => new List<String>() };
        demo_p_EssPdfJob.deleteSignatureFiles(new Set<Id>(), notes);
        demo_p_EssPdfJob.deleteSignatureFiles(new Set<Id>{ visitId }, notes);
        System.assert(notes.get(visitId).isEmpty(), notes);
        // a signature file the rep can't delete (another user's): a SAP line, never an exception
        Boolean csFile = true;
        try {
            System.runAs(cs) {
                insert new ContentVersion(Title = 'Signature_ESS-x', PathOnClient = 'Signature_ESS-x.png', VersionData = Blob.valueOf('x'), FirstPublishLocationId = visitId);
            }
        } catch (Exception ex) { csFile = false; }
        System.runAs(tm) { demo_p_EssPdfJob.deleteSignatureFiles(new Set<Id>{ visitId }, notes); }
        Integer left = files(visitId, 'png').size();
        System.assert(!csFile || left == 0 || (left == 1 && notes.get(visitId).size() == 1 && notes.get(visitId)[0].startsWith('Signature file not deleted')),
            left + ' ' + notes);
        Test.stopTest();
    }

    /** A reopened ESS (status back to New / Incomplete by Back Office or an admin) loses its old signature: the next PDF says Not signed. */
    @IsTest
    static void reopenClearsTheSignature() {
        User tm = u('dptm'), cs = u('dpcs');
        Id visitId = openEss(tm, cs);
        System.runAs(tm) { // its queued PDF job doesn't run outside start / stop test, so the signature and its file are still there
            update new Visit(Id = visitId, demo_p_ESS_Status__c = 'Submitted', demo_p_Submitted_Offline__c = false, demo_p_Signature__c = PNG,
                             demo_p_Signed_By__c = 'Dr. Jane Roe', demo_p_Signer_Title__c = 'Head of Cath Lab', demo_p_Signed_On__c = System.now());
        }
        System.assertEquals(1, files(visitId, 'png').size());
        Id sigDoc = files(visitId, 'png')[0].ContentDocumentId;
        Integer purged = demo_p_EssPdfJob.signaturesPurged;
        // an unrelated edit after submit keeps it
        demo_p_EssLock.withBypass(new List<Visit>{ new Visit(Id = visitId, demo_p_ESS_Status__c = 'PO Pending') });
        System.assertEquals('Dr. Jane Roe', [SELECT demo_p_Signed_By__c FROM Visit WHERE Id = :visitId].demo_p_Signed_By__c);

        demo_p_EssLock.withBypass(new List<Visit>{ new Visit(Id = visitId, demo_p_ESS_Status__c = 'Incomplete') }); // reopened
        Visit v = [SELECT demo_p_Signature__c, demo_p_Signed_By__c, demo_p_Signer_Title__c, demo_p_Signed_On__c FROM Visit WHERE Id = :visitId];
        System.assertEquals(null, v.demo_p_Signature__c);
        System.assertEquals(null, v.demo_p_Signed_By__c);
        System.assertEquals(null, v.demo_p_Signer_Title__c);
        System.assertEquals(null, v.demo_p_Signed_On__c);
        System.assertEquals(0, files(visitId, 'png').size(), 'the leftover signature file is deleted');
        System.assertEquals(0, [SELECT COUNT() FROM ContentDocument WHERE Id = :sigDoc AND IsDeleted = false ALL ROWS], 'deleted');
        System.assertEquals(purged + 1, demo_p_EssPdfJob.signaturesPurged, 'and purged from the Recycle Bin (as the admin who reopened)');
        Test.setCurrentPage(Page.demo_p_EssPdf);
        ApexPages.currentPage().getParameters().put('id', visitId);
        System.runAs(tm) { System.assert(!new demo_p_EssPdfController().signed, 'Not signed unless the rep signs again'); }

        // helpers: New / Incomplete -> New / Incomplete is not a reopen; no old values: not a reopen
        Visit a = new Visit(demo_p_ESS_Status__c = 'Incomplete');
        System.assert(!demo_p_EssPdfJob.reopened(a, null));
        demo_p_EssPdfJob.deleteSignaturesOnReopen(new List<Visit>{ a }, null);
    }

    @IsTest
    static void pageShowsVisitLinesTotalAndSignature() {
        User tm = u('dptm'), cs = u('dpcs');
        Id visitId = openEss(tm, cs);
        Visit v0 = [SELECT Name, demo_p_Order__c, demo_p_Visit_Date__c FROM Visit WHERE Id = :visitId];
        // + a unit from the co-owner's trunk (TS owner name comes through the without-sharing lookup) and an unmatched barcode
        demo_p_Non_Serialized_Product__c csRow = [SELECT Id, demo_p_Location__r.Name FROM demo_p_Non_Serialized_Product__c WHERE demo_p_Lot_Number__c = 'LMC2406' LIMIT 1];
        OrderItem mc = line(v0.demo_p_Order__c, 'DP-MC021', 'LMC2406', 'Invoice at Best Price - Charge');
        mc.demo_p_Stock__c = csRow.Id;
        mc.demo_p_Stock_Owner__c = cs.Id;
        insert new List<OrderItem>{ mc, line(v0.demo_p_Order__c, 'UNKNOWN', 'RAWSCAN0001', 'Invoice at Best Price - Charge') };
        Decimal mcPrice = [SELECT UnitPrice FROM PricebookEntry WHERE Product2.demo_p_Catalog_Number__c = 'DP-MC021' AND Pricebook2Id = :Test.getStandardPricebookId()].UnitPrice;
        demo_p_EssLock.withBypass(new List<Visit>{ new Visit(Id = visitId, demo_p_Signature__c = PNG, demo_p_Signed_By__c = 'Dr. Jane Roe',
                                                             demo_p_Signer_Title__c = 'Head of Cath Lab', demo_p_Signed_On__c = System.now()) });
        Test.setCurrentPage(Page.demo_p_EssPdf);
        ApexPages.currentPage().getParameters().put('id', visitId);
        System.runAs(tm) {
            demo_p_EssPdfController c = new demo_p_EssPdfController();
            System.assert(c.found);
            System.assertEquals('Demo', c.company);
            System.assertEquals(v0.Name, c.essNumber);
            System.assertEquals(tm.Name, c.primaryOwner);
            System.assertEquals(cs.Name, c.coOwners);
            System.assertEquals(demo_p_EssPdfController.iso(v0.demo_p_Visit_Date__c), c.procedureDate);
            System.assertNotEquals(null, c.accountName);
            System.assertEquals(5, c.rows.size(), 'one row per line');
            System.assertEquals(demo_p_EssPdfController.money(2400 + mcPrice), c.goodsTotal, 'two charge lines at 1,200 + the MC021 unit; no-charge and unknown lines count 0');
            System.assert(c.excludesBilling);
            demo_p_EssPdfController.Row last = c.rows[c.rows.size() - 1];
            System.assertEquals('Unknown Product', last.description, 'unknown products last');
            System.assertEquals('', last.productCode);
            System.assertEquals('', last.lotOrSerial, 'the raw barcode is not printed');
            System.assertEquals('Billing will price the line', last.unitPrice);
            Boolean sawNoCharge = false, sawCoOwnerTrunk = false;
            for (demo_p_EssPdfController.Row r : c.rows) {
                System.assertEquals(1, r.qty);
                if (r.unitPrice == 'No charge') sawNoCharge = true;
                if (r.lotOrSerial == 'LMC2406') {
                    sawCoOwnerTrunk = true;
                    System.assertEquals(cs.Name, r.tsOwner);
                    System.assertEquals('DP-MC021', r.productCode);
                }
            }
            System.assert(sawNoCharge && sawCoOwnerTrunk);
            System.assert(c.signed);
            System.assertEquals('Dr. Jane Roe', c.signerName);
            System.assertEquals('Head of Cath Lab', c.signerTitle);
            System.assertNotEquals('-', c.signedOn);
            System.assertEquals(null, c.signatureSrc, 'no signature file yet: no image, never a data: URI');
            System.assertEquals(60, c.signatureWidth, 'PNG width read from IHDR, not scaled up');
            System.assertEquals(20, c.signatureHeight);
            demo_p_EssPdfJob.saveSignatures(new Set<Id>{ visitId });
            System.assert(new demo_p_EssPdfController().signatureSrc.startsWith(SIG_URL), 'the signature file is linked');

            // getEssContext carries the Submit tab's VISIT block
            demo_p_EssController.Context ctx = demo_p_EssController.getEssContext(visitId);
            System.assertNotEquals(null, ctx.orderNumber);
            System.assertNotEquals(null, ctx.visitDate);
            System.assertEquals('Dr. Jane Roe', ctx.signedBy);
        }

        // unsigned / unknown id
        demo_p_EssLock.withBypass(new List<Visit>{ new Visit(Id = visitId, demo_p_Signature__c = null, demo_p_Signed_By__c = null) });
        System.assert(!new demo_p_EssPdfController().signed);
        ApexPages.currentPage().getParameters().put('id', 'not-an-id');
        System.assert(!new demo_p_EssPdfController().found);
    }

    @IsTest
    static void helpersAndGuards() {
        System.assertEquals('$0.00', demo_p_EssPdfController.money(0));
        System.assertEquals('$1,234,567.50', demo_p_EssPdfController.money(1234567.5));
        System.assertEquals('-$12.00', demo_p_EssPdfController.money(-12));
        System.assertEquals('-', demo_p_EssPdfController.day(null));
        System.assertEquals('5 Jan 2027', demo_p_EssPdfController.day(Date.newInstance(2027, 1, 5)));
        System.assertEquals('2027-01-05', demo_p_EssPdfController.iso(Date.newInstance(2027, 1, 5)));
        System.assertEquals('-', demo_p_EssPdfController.iso(null));
        System.assertEquals(new List<String>{ '1 Main St', 'Suite 2', 'Springfield, IL', '62701', 'United States' },
            demo_p_EssPdfController.address(new Account(BillingStreet = '1 Main St\nSuite 2', BillingCity = 'Springfield', BillingState = 'IL',
                                                        BillingPostalCode = '62701', BillingCountry = 'United States')));
        System.assertEquals(0, demo_p_EssPdfController.address(new Account()).size());
        List<Integer> fallback = demo_p_EssPdfController.pngSize('bm90IGEgcG5n');
        System.assertEquals(2, fallback.size());

        // Name is an auto number (not writable), so the in-memory visit comes from JSON
        Visit fake = (Visit) JSON.deserialize('{"Name":"00000001","demo_p_Visit_Date__c":"2026-12-12","Account":{"Name":"St. Mary\'s / North: A&E"}}', Visit.class);
        System.assertEquals('ESS-00000001_St. Mary\'s North A&E_2026-12-12', demo_p_EssPdfJob.fileTitle(fake));

        // open visits are skipped; one job per transaction for the same ids
        User tm = u('dptm'), cs = u('dpcs');
        Id visitId = openEss(tm, cs);
        demo_p_EssPdfJob.run(new Set<Id>{ visitId });
        System.assertEquals(0, pdfs(visitId).size(), 'no PDF while the ESS is open');
        demo_p_EssLock.withBypass(new List<Visit>{ new Visit(Id = visitId, demo_p_Signature__c = 'not a png', demo_p_Signed_By__c = 'X') });
        demo_p_EssPdfJob.saveSignatures(new Set<Id>{ visitId });
        System.assertEquals(0, files(visitId, 'png').size(), 'only PNG data URLs become files');
        Test.startTest();
        demo_p_EssPdfJob.enqueue(new Set<Id>{ visitId });
        demo_p_EssPdfJob.enqueue(new Set<Id>{ visitId });
        System.assertEquals(1, Limits.getQueueableJobs(), 'queued once');
        Test.stopTest();
    }
}

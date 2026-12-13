/**
 * demo_p lightweight FIM demo, Stage 4 §4.3 step 6: what happens when an ESS is submitted (live or after an offline sync).
 * without sharing: the rep only has Read on a co-owner's trunk but its stock must still go down.
 */
public without sharing class demo_p_EssSubmitService {
    @TestVisible static Integer emailsSent = 0;

    public static void submit(Set<Id> visitIds) {
        Map<Id, Visit> visits = new Map<Id, Visit>([SELECT Id, OwnerId, Owner.Name, AccountId, Account.Name, demo_p_SAP_Log__c, demo_p_Order__c
                                                    FROM Visit WHERE Id IN :visitIds]);
        List<OrderItem> lines = [SELECT Id, OrderId, Order.demo_p_Visit__c, Product2Id, Product2.Name, Product2.demo_p_Catalog_Number__c, UnitPrice, demo_p_Reason__c,
                                 demo_p_Replenish__c, demo_p_Lot_Number__c, demo_p_Serial_Number__c, demo_p_Stock__c, demo_p_Stock_Owner__c
                                 FROM OrderItem WHERE Order.demo_p_Visit__c IN :visitIds ORDER BY CreatedDate];
        Map<Id, Id> visitByOrder = new Map<Id, Id>();
        Set<Id> owners = new Set<Id>();
        for (OrderItem l : lines) {
            visitByOrder.put(l.OrderId, l.Order.demo_p_Visit__c);
            if (l.demo_p_Stock_Owner__c == null) l.demo_p_Stock_Owner__c = visits.get(l.Order.demo_p_Visit__c).OwnerId;
            owners.add(l.demo_p_Stock_Owner__c);
        }

        // 2. stock recheck in the stock owner's trunk, 3. consume
        Map<Id, Id> trunkByRep = demo_p_ReplenishmentService.trunksByRep(owners);
        Map<Id, demo_p_Non_Serialized_Product__c> rows = new Map<Id, demo_p_Non_Serialized_Product__c>(
            [SELECT Id, demo_p_Location__c, demo_p_Product__c, demo_p_Lot_Number__c, demo_p_Serial_Number__c, demo_p_Quantity__c
             FROM demo_p_Non_Serialized_Product__c WHERE demo_p_Location__c IN :trunkByRep.values() AND demo_p_Quantity__c > 0 ORDER BY demo_p_Expiration_Date__c]);
        Map<String, List<demo_p_Non_Serialized_Product__c>> byKey = new Map<String, List<demo_p_Non_Serialized_Product__c>>();
        for (demo_p_Non_Serialized_Product__c r : rows.values()) {
            String k = key(r.demo_p_Location__c, r.demo_p_Product__c, r.demo_p_Lot_Number__c, r.demo_p_Serial_Number__c);
            if (!byKey.containsKey(k)) byKey.put(k, new List<demo_p_Non_Serialized_Product__c>());
            byKey.get(k).add(r);
        }
        Map<Id, demo_p_Non_Serialized_Product__c> touched = new Map<Id, demo_p_Non_Serialized_Product__c>();
        for (OrderItem l : lines) {
            Id trunk = trunkByRep.get(l.demo_p_Stock_Owner__c);
            demo_p_Non_Serialized_Product__c hit = null;
            demo_p_Non_Serialized_Product__c linked = l.demo_p_Stock__c == null ? null : rows.get(l.demo_p_Stock__c);
            if (linked != null && linked.demo_p_Location__c == trunk && linked.demo_p_Quantity__c > 0
                && key(trunk, l.Product2Id, l.demo_p_Lot_Number__c, l.demo_p_Serial_Number__c) == key(linked.demo_p_Location__c, linked.demo_p_Product__c, linked.demo_p_Lot_Number__c, linked.demo_p_Serial_Number__c)) {
                hit = linked;
            } else if (trunk != null) {
                for (demo_p_Non_Serialized_Product__c r : byKey.containsKey(key(trunk, l.Product2Id, l.demo_p_Lot_Number__c, l.demo_p_Serial_Number__c))
                        ? byKey.get(key(trunk, l.Product2Id, l.demo_p_Lot_Number__c, l.demo_p_Serial_Number__c)) : new List<demo_p_Non_Serialized_Product__c>()) {
                    if (r.demo_p_Quantity__c > 0) { hit = r; break; }
                }
            }
            if (hit == null) {
                // not in the stock owner's trunk: still replenishable (to that trunk) when the rep asked for it (2026-12-12);
                // only the UNKNOWN product (unmatched barcode) is never replenished: there is no real product to send
                l.demo_p_Stock__c = null;
                l.demo_p_Not_In_Stock__c = true;
                if (l.Product2.demo_p_Catalog_Number__c == demo_p_EssService.UNKNOWN_CATALOG) l.demo_p_Replenish__c = false;
            } else {
                l.demo_p_Stock__c = hit.Id;
                l.demo_p_Not_In_Stock__c = false;
                hit.demo_p_Quantity__c -= 1;
                touched.put(hit.Id, hit);
            }
            // 4. price, 5. approval split
            if (demo_p_EssService.isNoCharge(l.demo_p_Reason__c)) l.UnitPrice = 0;
            l.demo_p_Approval_Status__c = (l.demo_p_Replenish__c && demo_p_EssService.NEEDS_APPROVAL.contains(l.demo_p_Reason__c)) ? 'Pending' : 'Not Required';
        }
        update touched.values();
        demo_p_EssLock.withBypass(lines);

        // approver: the hospital's team member with role AD, else Back Office
        Set<Id> accounts = new Set<Id>();
        for (Visit v : visits.values()) accounts.add(v.AccountId);
        Map<Id, Id> adByAccount = new Map<Id, Id>();
        for (AccountTeamMember m : [SELECT AccountId, UserId FROM AccountTeamMember WHERE AccountId IN :accounts AND TeamMemberRole = 'AD' ORDER BY CreatedDate]) {
            if (!adByAccount.containsKey(m.AccountId)) adByAccount.put(m.AccountId, m.UserId);
        }

        Map<Id, List<String>> sap = new Map<Id, List<String>>();
        Map<Id, Integer> pending = new Map<Id, Integer>();
        Map<Id, List<OrderItem>> pendingLines = new Map<Id, List<OrderItem>>();
        Map<Id, Integer> charge = new Map<Id, Integer>(), demo = new Map<Id, Integer>();
        List<OrderItem> replenishNow = new List<OrderItem>();
        for (Id vId : visits.keySet()) {
            sap.put(vId, new List<String>()); pending.put(vId, 0); pendingLines.put(vId, new List<OrderItem>()); charge.put(vId, 0); demo.put(vId, 0);
        }
        for (OrderItem l : lines) {
            Id vId = l.Order.demo_p_Visit__c;
            if (!demo_p_EssService.isNoCharge(l.demo_p_Reason__c)) charge.put(vId, charge.get(vId) + 1);
            if (l.demo_p_Reason__c == 'Demo In Field (Non-sterile use)') demo.put(vId, demo.get(vId) + 1);
            if (l.demo_p_Approval_Status__c == 'Pending') { pending.put(vId, pending.get(vId) + 1); pendingLines.get(vId).add(l); }
            else if (l.demo_p_Replenish__c) replenishNow.add(l);
        }
        for (Id vId : visits.keySet()) {
            if (charge.get(vId) > 0) sap.get(vId).add('Billing log created — ' + charge.get(vId) + (charge.get(vId) == 1 ? ' charge line' : ' charge lines'));
            if (demo.get(vId) > 0) sap.get(vId).add('Demo stock log created — ' + demo.get(vId) + (demo.get(vId) == 1 ? ' line' : ' lines'));
        }
        // 6. replenishment for lines that need no approval
        Map<Id, List<String>> prSap = demo_p_ReplenishmentService.raise(replenishNow, visitByOrder, null);
        for (Id vId : prSap.keySet()) sap.get(vId).addAll(prSap.get(vId));

        List<Visit> upd = new List<Visit>();
        List<Messaging.SingleEmailMessage> mails = new List<Messaging.SingleEmailMessage>();
        Map<Integer, Id> mailVisit = new Map<Integer, Id>();
        for (Visit v : visits.values()) {
            Integer p = pending.get(v.Id);
            Id approver = adByAccount.containsKey(v.AccountId) ? adByAccount.get(v.AccountId) : demo_p_Config.backOfficeUserId();
            if (p > 0) {
                sap.get(v.Id).add('Waiting for AD approval — ' + p + (p == 1 ? ' line' : ' lines'));
                if (approver != null) { mailVisit.put(mails.size(), v.Id); mails.add(approvalMail(v, approver, pendingLines.get(v.Id))); }
            }
            upd.add(new Visit(Id = v.Id, demo_p_Submitted_On__c = System.now(), demo_p_Approval_Lines_Pending__c = p, demo_p_Approver__c = approver));
        }
        // 7. one email per ESS to the approver; a failed email never stops the submit. A sent one is logged on the ESS's
        //    Activity timeline (demo_p_EmailLog, never throws; a logging failure only adds a SAP panel line).
        if (!mails.isEmpty()) {
            List<demo_p_EmailLog.Entry> logs = new List<demo_p_EmailLog.Entry>();
            try {
                List<Messaging.SendEmailResult> res = Messaging.sendEmail(mails, false);
                for (Integer i = 0; i < res.size(); i++) {
                    if (res[i].isSuccess()) { emailsSent++; logs.add(new demo_p_EmailLog.Entry(mailVisit.get(i), mails[i])); }
                    else sap.get(mailVisit.get(i)).add('Approval email not sent (' + res[i].getErrors()[0].getMessage().left(80) + ')');
                }
            } catch (Exception e) {
                for (Id vId : mailVisit.values()) sap.get(vId).add('Approval email not sent (' + e.getMessage().left(80) + ')');
            }
            demo_p_EmailLog.addNotes(sap, demo_p_EmailLog.log(logs));
        }
        for (Visit u : upd) u.demo_p_SAP_Log__c = demo_p_EssService.appendSap(visits.get(u.Id).demo_p_SAP_Log__c, sap.get(u.Id));
        demo_p_EssLock.withBypass(upd);

        // 8. bell to Back Office
        Id bo = demo_p_Config.backOfficeUserId();
        if (bo != null) {
            for (Visit v : visits.values()) demo_p_Notify.bell(new Set<Id>{ bo }, 'ESS submitted — ' + v.Account.Name + ' — ' + v.Owner.Name, null, v.Id);
        }

        // 9. ESS PDF (§4.10): the signature PNG is saved as a file on the visit now; the PDF is rendered, saved to Files and
        //    emailed by a Queueable after this commit, as the submitting user. Never throws.
        demo_p_EssPdfJob.enqueue(visits.keySet());
    }

    static String key(Id loc, Id product, String lot, String serial) {
        return loc + '|' + product + '|' + (String.isNotBlank(serial) ? 'S|' + serial.toUpperCase() : 'L|' + (lot == null ? '' : lot.toUpperCase()));
    }

    static Messaging.SingleEmailMessage approvalMail(Visit v, Id approver, List<OrderItem> pend) {
        Messaging.SingleEmailMessage m = new Messaging.SingleEmailMessage();
        m.setTargetObjectId(approver);
        m.setSaveAsActivity(false);
        m.setSubject('ESS needs your approval — ' + v.Account.Name + ' — ' + v.Owner.Name);
        List<String> body = new List<String>{ v.Owner.Name + ' submitted an ESS at ' + v.Account.Name + '.', '',
            pend.size() + (pend.size() == 1 ? ' line needs' : ' lines need') + ' your decision on free replacement stock:' };
        for (OrderItem l : pend) {
            body.add('  • ' + l.Product2.Name + ' — ' + (String.isNotBlank(l.demo_p_Serial_Number__c) ? 'SN ' + l.demo_p_Serial_Number__c : 'Lot ' + l.demo_p_Lot_Number__c) + ' — ' + l.demo_p_Reason__c);
        }
        body.add('');
        body.add('Open the ESS: ' + URL.getOrgDomainUrl().toExternalForm() + '/' + v.Id);
        m.setPlainTextBody(String.join(body, '\n'));
        return m;
    }
}

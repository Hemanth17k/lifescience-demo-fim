/**
 * demo_p lightweight FIM demo, Stage 6: audit lines (demo_p_Scan_Line__c).
 *  - Scan rows: owner = audit owner, quantity defaults to 1, client-key dedupe, locked once the audit is submitted.
 *  - Tally rows: office and our services only.
 *  - First scan moves the audit New -> In Progress and stamps First Scan On (also after an offline sync).
 */
public without sharing class demo_p_ScanLineHandler {
    public static void run() {
        List<demo_p_Scan_Line__c> recs = (List<demo_p_Scan_Line__c>) (Trigger.isDelete ? Trigger.old : Trigger.new);
        Set<Id> visitIds = new Set<Id>();
        for (demo_p_Scan_Line__c r : recs) if (r.demo_p_Visit__c != null) visitIds.add(r.demo_p_Visit__c);
        if (visitIds.isEmpty()) return;
        Id auditRt = demo_p_Config.rtId('Visit', 'demo_p_Audit');
        Map<Id, Visit> visits = new Map<Id, Visit>([SELECT Id, OwnerId, demo_p_Audit_Status__c, demo_p_First_Scan_On__c FROM Visit
                                                    WHERE Id IN :visitIds AND RecordTypeId = :auditRt]);
        if (visits.isEmpty()) return;
        Boolean exempt = demo_p_AuditLock.exempt();
        Map<Id, demo_p_Scan_Line__c> olds = (Map<Id, demo_p_Scan_Line__c>) Trigger.oldMap;

        if (Trigger.isAfter) {
            List<Visit> start = new List<Visit>();
            for (Id vid : visitIds) {
                Visit v = visits.get(vid);
                if (v == null) continue;
                Boolean hasScan = false;
                for (demo_p_Scan_Line__c r : recs) if (r.demo_p_Visit__c == vid && r.demo_p_Row_Type__c == 'Scan') hasScan = true;
                if (!hasScan) continue;
                Visit u = new Visit(Id = vid);
                Boolean change = false;
                if (v.demo_p_Audit_Status__c == 'New') { u.demo_p_Audit_Status__c = 'In Progress'; change = true; }
                if (v.demo_p_First_Scan_On__c == null) { u.demo_p_First_Scan_On__c = System.now(); change = true; }
                if (change) start.add(u);
            }
            demo_p_AuditLock.withBypass(start);
            return;
        }

        if (Trigger.isInsert) {
            for (demo_p_Scan_Line__c r : recs) {
                if (!visits.containsKey(r.demo_p_Visit__c)) continue;
                if (String.isBlank(r.demo_p_Row_Type__c)) r.demo_p_Row_Type__c = 'Scan';
                if (r.demo_p_Row_Type__c == 'Scan' && (r.demo_p_Quantity__c == null || r.demo_p_Quantity__c < 1)) r.demo_p_Quantity__c = 1;
                if (r.demo_p_Row_Type__c == 'Scan' && String.isNotBlank(r.demo_p_Serial_Number__c)) r.demo_p_Quantity__c = 1;
                r.OwnerId = visits.get(r.demo_p_Visit__c).OwnerId;
            }
        }

        // lock
        if (!exempt) {
            for (demo_p_Scan_Line__c r : recs) {
                Visit v = visits.get(r.demo_p_Visit__c);
                if (v == null) continue;
                String rowType = Trigger.isUpdate ? olds.get(r.Id).demo_p_Row_Type__c : r.demo_p_Row_Type__c;
                if (rowType == 'Tally' || r.demo_p_Row_Type__c == 'Tally') r.addError('Tally rows are worked out by Salesforce and changed by the office only.');
                else if (!demo_p_AuditLock.OPEN.contains(v.demo_p_Audit_Status__c)) r.addError(demo_p_AuditLock.MSG);
            }
        }
        if (!Trigger.isInsert) return;

        // client-key dedupe (an offline draft sent twice)
        Set<String> keys = new Set<String>();
        for (demo_p_Scan_Line__c r : recs) if (String.isNotBlank(r.demo_p_Client_Key__c)) keys.add(r.demo_p_Client_Key__c);
        if (keys.isEmpty()) return;
        Set<String> existing = new Set<String>();
        for (demo_p_Scan_Line__c e : [SELECT demo_p_Client_Key__c FROM demo_p_Scan_Line__c WHERE demo_p_Client_Key__c IN :keys AND demo_p_Visit__c IN :visits.keySet()]) {
            existing.add(e.demo_p_Client_Key__c);
        }
        Set<String> inBatch = new Set<String>();
        for (demo_p_Scan_Line__c r : recs) {
            if (String.isBlank(r.demo_p_Client_Key__c)) continue;
            if (existing.contains(r.demo_p_Client_Key__c) || !inBatch.add(r.demo_p_Client_Key__c)) r.addError('This scan is already on the audit.');
        }
    }
}

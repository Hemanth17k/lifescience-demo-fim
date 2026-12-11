/**
 * demo_p lightweight FIM demo, Stage 6: the office tally card (Recon + Run). Reps see the result read-only.
 */
public with sharing class demo_p_AuditTallyController {
    static final Set<String> RESULT = new Set<String>{ 'Submitted', 'Discrepancy', 'Completed' };

    public class Row {
        @AuraEnabled public Id id;
        @AuraEnabled public String product;
        @AuraEnabled public String catalogNumber;
        @AuraEnabled public String ident;
        @AuraEnabled public Date expiry;
        @AuraEnabled public Boolean expired;
        @AuraEnabled public Decimal scanned;
        @AuraEnabled public Decimal expected;
        @AuraEnabled public Decimal accounted;
        @AuraEnabled public Decimal recon;
        @AuraEnabled public Decimal diff;
    }
    public class Tally {
        @AuraEnabled public String status;
        @AuraEnabled public Boolean hasResult = false;
        @AuraEnabled public Boolean canEdit = false;
        @AuraEnabled public Integer offCount = 0;
        @AuraEnabled public List<Row> rows = new List<Row>();
    }
    public class ReconChange {
        @AuraEnabled public Id id { get; set; }
        @AuraEnabled public Integer recon { get; set; }
    }

    @AuraEnabled
    public static Tally getTally(Id visitId) {
        try {
            Visit v = [SELECT Id, demo_p_Audit_Status__c FROM Visit WHERE Id = :visitId];
            Tally t = new Tally();
            t.status = v.demo_p_Audit_Status__c;
            t.hasResult = RESULT.contains(t.status);
            t.canEdit = t.hasResult && FeatureManagement.checkPermission('demo_p_Recon');
            for (demo_p_Scan_Line__c r : new Elevated().tally(visitId)) {
                Row x = new Row();
                x.id = r.Id; x.product = r.demo_p_Product__c == null ? 'Unknown barcode' : r.demo_p_Product__r.Name;
                x.catalogNumber = r.demo_p_Product__r.demo_p_Catalog_Number__c;
                x.ident = String.isNotBlank(r.demo_p_Serial_Number__c) ? 'SN ' + r.demo_p_Serial_Number__c : (String.isBlank(r.demo_p_Lot_Number__c) ? '' : (r.demo_p_Product__c == null ? r.demo_p_Lot_Number__c : 'Lot ' + r.demo_p_Lot_Number__c));
                x.expiry = r.demo_p_Expiration_Date__c; x.expired = r.demo_p_Is_Expired__c;
                x.scanned = nz(r.demo_p_Scanned__c); x.expected = nz(r.demo_p_Expected__c); x.accounted = nz(r.demo_p_Accounted__c); x.recon = nz(r.demo_p_Recon__c);
                x.diff = x.scanned + x.accounted + x.recon - x.expected;
                if (x.diff != 0) t.offCount++;
                t.rows.add(x);
            }
            return t;
        } catch (Exception e) {
            throw aura(e);
        }
    }

    /** Saves Recon on the given rows, then runs the tally. Office only (demo_p_Recon). */
    @AuraEnabled
    public static Tally saveAndRun(Id visitId, List<ReconChange> changes) {
        try {
            if (!FeatureManagement.checkPermission('demo_p_Recon')) throw new demo_p_Config.DemoException('Only the office can change Recon or run the tally.');
            Visit v = [SELECT Id, demo_p_Audit_Status__c FROM Visit WHERE Id = :visitId];
            if (!RESULT.contains(v.demo_p_Audit_Status__c)) throw new demo_p_Config.DemoException('The audit is ' + v.demo_p_Audit_Status__c + '. It has no tally yet.');
            new Elevated().save(visitId, changes == null ? new List<ReconChange>() : changes);
            demo_p_AuditTallyService.run(new Set<Id>{ visitId });
        } catch (Exception e) {
            throw aura(e);
        }
        return getTally(visitId);
    }

    static Decimal nz(Decimal d) { return d == null ? 0 : d; }

    static AuraHandledException aura(Exception e) {
        String m = e instanceof DmlException ? ((DmlException) e).getDmlMessage(0) : e.getMessage();
        AuraHandledException a = new AuraHandledException(m);
        a.setMessage(m);
        return a;
    }

    without sharing class Elevated {
        List<demo_p_Scan_Line__c> tally(Id visitId) {
            return [SELECT Id, demo_p_Product__c, demo_p_Product__r.Name, demo_p_Product__r.demo_p_Catalog_Number__c, demo_p_Lot_Number__c,
                           demo_p_Serial_Number__c, demo_p_Expiration_Date__c, demo_p_Is_Expired__c, demo_p_Scanned__c, demo_p_Expected__c,
                           demo_p_Accounted__c, demo_p_Recon__c
                    FROM demo_p_Scan_Line__c WHERE demo_p_Visit__c = :visitId AND demo_p_Row_Type__c = 'Tally'
                    ORDER BY demo_p_Product__r.Name NULLS LAST, demo_p_Lot_Number__c, demo_p_Serial_Number__c];
        }
        void save(Id visitId, List<ReconChange> changes) {
            Map<Id, demo_p_Scan_Line__c> mine = new Map<Id, demo_p_Scan_Line__c>(tally(visitId));
            List<demo_p_Scan_Line__c> upd = new List<demo_p_Scan_Line__c>();
            for (ReconChange c : changes) {
                if (!mine.containsKey(c.id)) throw new demo_p_Config.DemoException('That row is not on this audit.');
                upd.add(new demo_p_Scan_Line__c(Id = c.id, demo_p_Recon__c = c.recon == null ? 0 : c.recon));
            }
            demo_p_AuditLock.withBypass(upd);
        }
    }
}

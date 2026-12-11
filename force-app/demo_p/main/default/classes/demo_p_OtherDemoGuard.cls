/**
 * demo_p lightweight FIM demo: used ONLY by the one-line guards in other demos' triggers.
 * Returns true when every record in the batch belongs to demo_p, so their trigger can skip it.
 * Any doubt (mixed batch, unknown object, error) returns false = their old behaviour.
 */
public without sharing class demo_p_OtherDemoGuard {
    static Map<Id, Boolean> locationIsOurs = new Map<Id, Boolean>();

    public static Boolean allOurs(List<SObject> recs) {
        try {
            if (recs == null || recs.isEmpty()) return false;
            Schema.SObjectType t = recs[0].getSObjectType();
            if (t == Schema.Location.SObjectType) {
                for (SObject r : recs) if (r.get('demo_p_Is_Demo__c') != true) return false;
                return true;
            }
            if (t == ProductItem.SObjectType) {
                Set<Id> need = new Set<Id>();
                for (SObject r : recs) {
                    Id loc = (Id) r.get('LocationId');
                    if (loc == null) return false;
                    if (!locationIsOurs.containsKey(loc)) need.add(loc);
                }
                if (!need.isEmpty()) {
                    for (Id loc : need) locationIsOurs.put(loc, false);
                    for (Schema.Location l : [SELECT Id, demo_p_Is_Demo__c FROM Location WHERE Id IN :need]) {
                        locationIsOurs.put(l.Id, l.demo_p_Is_Demo__c == true);
                    }
                }
                for (SObject r : recs) if (locationIsOurs.get((Id) r.get('LocationId')) != true) return false;
                return true;
            }
            if (demo_p_Config.ourRecordTypeIds(t).isEmpty()) return false;
            for (SObject r : recs) if (!demo_p_Config.hasOurRecordType(r)) return false;
            return true;
        } catch (Exception e) {
            return false;
        }
    }
}

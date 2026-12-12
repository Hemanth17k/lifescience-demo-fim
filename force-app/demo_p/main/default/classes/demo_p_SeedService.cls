/**
 * demo_p lightweight FIM demo, Stage 8 §8.2: fixed baseline data. Safe to run twice (finds before it creates).
 * Two transactions because user/permission DML can't mix with business-record DML:
 *   step 1: demo_p_SeedService.seedUsers();   step 2: demo_p_SeedService.seedData();
 * Names are fictional. Demo users get no welcome email; their email is the running admin's.
 */
public without sharing class demo_p_SeedService {
    public static final String SEED = 'Seed';

    // alias -> [first, last, role, profile, permission sets (comma), offline]
    @TestVisible static final Map<String, List<String>> USERS = new Map<String, List<String>>{
        'dptm'  => new List<String>{ 'Tara', 'Mendez', 'demo_p_TM', 'demo_p Field User', 'demo_p_Base,demo_p_TM', 'Y' },
        'dpatm' => new List<String>{ 'Alex', 'Turner', 'demo_p_ATM', 'demo_p Field User', 'demo_p_Base,demo_p_ATM', 'Y' },
        'dpcs'  => new List<String>{ 'Casey', 'Shah', 'demo_p_CS', 'demo_p Field User', 'demo_p_Base,demo_p_CS', 'Y' },
        'dpad'  => new List<String>{ 'Dana', 'Adler', 'demo_p_AD', 'demo_p Field User', 'demo_p_Base,demo_p_AD', 'N' },
        'dpbo'  => new List<String>{ 'Jordan', 'Price', 'demo_p_Back_Office', 'demo_p Office User', 'demo_p_Base,demo_p_BO,demo_p_BO_Admin,demo_p_Recon,demo_p_Recon_Admin', 'N' }
    };

    public static String usernameFor(String alias) {
        return alias + '.demo_p@fimdemo-' + String.valueOf(UserInfo.getOrganizationId()).left(15).toLowerCase() + '.com';
    }

    /** Step 1: 5 users, licences and permission sets. */
    public static Map<String, Id> seedUsers() {
        Map<String, Id> profiles = new Map<String, Id>();
        for (Profile p : [SELECT Id, Name FROM Profile WHERE Name IN ('demo_p Field User', 'demo_p Office User')]) profiles.put(p.Name, p.Id);
        Map<String, Id> roles = new Map<String, Id>();
        for (UserRole r : [SELECT Id, DeveloperName FROM UserRole WHERE DeveloperName LIKE 'demo_p_%']) roles.put(r.DeveloperName, r.Id);

        Map<String, String> usernames = new Map<String, String>();
        for (String a : USERS.keySet()) usernames.put(a, usernameFor(a));
        Map<String, User> existing = new Map<String, User>();
        for (User u : [SELECT Id, Username FROM User WHERE Username IN :usernames.values()]) existing.put(u.Username, u);

        String email = [SELECT Email FROM User WHERE Id = :UserInfo.getUserId()].Email;
        List<User> toInsert = new List<User>();
        for (String a : USERS.keySet()) {
            if (existing.containsKey(usernames.get(a))) continue;
            List<String> d = USERS.get(a);
            toInsert.add(new User(Alias = a, Username = usernames.get(a), Email = email, FirstName = d[0], LastName = d[1],
                UserRoleId = roles.get(d[2]), ProfileId = profiles.get(d[3]), TimeZoneSidKey = 'America/Los_Angeles',
                LocaleSidKey = 'en_US', EmailEncodingKey = 'UTF-8', LanguageLocaleKey = 'en_US', IsActive = true));
        }
        insert toInsert;

        Map<String, Id> ids = new Map<String, Id>();
        for (User u : [SELECT Id, Alias FROM User WHERE Username IN :usernames.values()]) ids.put(u.Alias, u.Id);

        // licences: Industries Visit for all, Mobile Offline for TM/ATM/CS
        Map<String, Id> psl = new Map<String, Id>();
        for (PermissionSetLicense l : [SELECT Id, DeveloperName FROM PermissionSetLicense WHERE DeveloperName IN ('IndustriesVisitPsl', 'MobileOfflineAppPlusUser')]) psl.put(l.DeveloperName, l.Id);
        Set<String> haveLic = new Set<String>();
        for (PermissionSetLicenseAssign x : [SELECT AssigneeId, PermissionSetLicenseId FROM PermissionSetLicenseAssign WHERE AssigneeId IN :ids.values()]) haveLic.add(x.AssigneeId + ':' + x.PermissionSetLicenseId);
        List<PermissionSetLicenseAssign> lic = new List<PermissionSetLicenseAssign>();
        for (String a : USERS.keySet()) {
            List<String> want = new List<String>{ 'IndustriesVisitPsl' };
            if (USERS.get(a)[5] == 'Y') want.add('MobileOfflineAppPlusUser');
            for (String w : want) {
                Id l = psl.get(w);
                if (l != null && !haveLic.contains(ids.get(a) + ':' + l)) lic.add(new PermissionSetLicenseAssign(AssigneeId = ids.get(a), PermissionSetLicenseId = l));
            }
        }
        insert lic;

        Map<String, Id> ps = new Map<String, Id>();
        for (PermissionSet p : [SELECT Id, Name FROM PermissionSet WHERE Name LIKE 'demo_p_%']) ps.put(p.Name, p.Id);
        Set<String> havePs = new Set<String>();
        for (PermissionSetAssignment x : [SELECT AssigneeId, PermissionSetId FROM PermissionSetAssignment WHERE AssigneeId IN :ids.values()]) havePs.add(x.AssigneeId + ':' + x.PermissionSetId);
        List<PermissionSetAssignment> psa = new List<PermissionSetAssignment>();
        for (String a : USERS.keySet()) {
            for (String n : USERS.get(a)[4].split(',')) {
                Id p = ps.get(n);
                if (p != null && !havePs.contains(ids.get(a) + ':' + p)) psa.add(new PermissionSetAssignment(AssigneeId = ids.get(a), PermissionSetId = p));
            }
        }
        insert psa;
        System.debug(LoggingLevel.INFO, 'demo_p seedUsers: ' + toInsert.size() + ' users, ' + lic.size() + ' licences, ' + psa.size() + ' permission sets');
        return ids;
    }

    /** Step 2: settings, WorkTypes, hospitals, teams, products, prices, locations, 22 stock rows. */
    public static void seedData() {
        Map<String, Id> u = new Map<String, Id>();
        Map<String, String> usernames = new Map<String, String>();
        for (String a : USERS.keySet()) usernames.put(usernameFor(a), a);
        for (User x : [SELECT Id, Username FROM User WHERE Username IN :usernames.keySet()]) u.put(usernames.get(x.Username), x.Id);
        if (u.size() < USERS.size()) throw new SeedException('Run demo_p_SeedService.seedUsers() first (found ' + u.size() + ' of ' + USERS.size() + ' users).');

        // WorkTypes
        Map<String, WorkType> wt = new Map<String, WorkType>();
        for (WorkType w : [SELECT Id, Name FROM WorkType WHERE Name IN ('Electronic Sticker Sheet', 'Inventory Audit')]) wt.put(w.Name, w);
        List<WorkType> newWt = new List<WorkType>();
        for (String n : new List<String>{ 'Electronic Sticker Sheet', 'Inventory Audit' }) {
            if (!wt.containsKey(n)) { WorkType w = new WorkType(Name = n, EstimatedDuration = 1, DurationType = 'Hours'); newWt.add(w); wt.put(n, w); }
        }
        insert newWt;
        // WorkType is Private: share both read-only with the demo_p roles (AD and below, Back Office)
        List<WorkTypeShare> wtShares = new List<WorkTypeShare>();
        for (Group g : [SELECT Id FROM Group WHERE (Type = 'RoleAndSubordinates' AND DeveloperName = 'demo_p_AD') OR (Type = 'Role' AND DeveloperName = 'demo_p_Back_Office')]) {
            for (WorkType w : wt.values()) wtShares.add(new WorkTypeShare(ParentId = w.Id, UserOrGroupId = g.Id, AccessLevel = 'Read', RowCause = 'Manual'));
        }
        Database.insert(wtShares, false); // already shared = fine

        // settings
        demo_p_Settings__c s = demo_p_Settings__c.getOrgDefaults();
        if (s == null || s.Id == null) s = new demo_p_Settings__c(SetupOwnerId = UserInfo.getOrganizationId());
        if (s.Id == null) s.demo_p_Triggers_On__c = true; // first seed only: never flips the kill switch back on
        if (s.demo_p_Expiring_Days__c == null) s.demo_p_Expiring_Days__c = 90;
        s.demo_p_Back_Office_User__c = u.get('dpbo');
        s.demo_p_ESS_WorkType_Id__c = wt.get('Electronic Sticker Sheet').Id;
        s.demo_p_Audit_WorkType_Id__c = wt.get('Inventory Audit').Id;
        if (s.demo_p_Scenario_Run__c == null) s.demo_p_Scenario_Run__c = 0;
        upsert s;

        // hospitals (owner TM)
        Id hospitalRt = demo_p_Config.rtId('Account', 'demo_p_Hospital');
        Map<String, String> codes = new Map<String, String>{ 'Northgate General' => 'HOSP-A', 'Lakeside Medical Center' => 'HOSP-B', 'Maple Ridge Hospital' => 'HOSP-C' };
        Map<String, Account> hosp = new Map<String, Account>();
        for (Account a : [SELECT Id, Name, demo_p_Hospital_Code__c FROM Account WHERE RecordTypeId = :hospitalRt AND demo_p_Hospital_Code__c IN :codes.values()]) hosp.put(a.demo_p_Hospital_Code__c, a);
        List<Account> newAcc = new List<Account>();
        for (String n : codes.keySet()) {
            if (hosp.containsKey(codes.get(n))) continue;
            Account a = new Account(Name = n, demo_p_Hospital_Code__c = codes.get(n), OwnerId = u.get('dptm'));
            a.put('RecordTypeId', hospitalRt);
            newAcc.add(a);
            hosp.put(codes.get(n), a);
        }
        insert newAcc;

        // account teams: A: CS, AD - B: ATM, AD - C: AD
        List<List<String>> team = new List<List<String>>{
            new List<String>{ 'HOSP-A', 'dpcs', 'CS' }, new List<String>{ 'HOSP-A', 'dpad', 'AD' },
            new List<String>{ 'HOSP-B', 'dpatm', 'ATM' }, new List<String>{ 'HOSP-B', 'dpad', 'AD' },
            new List<String>{ 'HOSP-C', 'dpad', 'AD' } };
        Set<String> haveTeam = new Set<String>();
        for (AccountTeamMember m : [SELECT AccountId, UserId FROM AccountTeamMember WHERE UserId IN :u.values()]) haveTeam.add(m.AccountId + ':' + m.UserId);
        List<AccountTeamMember> atm = new List<AccountTeamMember>();
        for (List<String> t : team) {
            Id acc = hosp.get(t[0]).Id, usr = u.get(t[1]);
            if (!haveTeam.contains(acc + ':' + usr)) {
                atm.add(new AccountTeamMember(AccountId = acc, UserId = usr, TeamMemberRole = t[2], AccountAccessLevel = 'Read', OpportunityAccessLevel = 'None', CaseAccessLevel = 'None'));
            }
        }
        insert atm;

        // products + standard prices. GTINs: demo-only GTIN-14s, stored as 14 digits (what GS1 AI (01) carries):
        // indicator 0 + GS1 prefix 952 (reserved by GS1 for demonstrations and examples) + company 0123 + item 0000n
        // + a valid GS1 mod-10 check digit. UNKNOWN has none, so no scan can match it.
        Id deviceRt = demo_p_Config.rtId('Product2', 'demo_p_Device');
        // catalog -> [name, segment, serialized, gtin, price]
        Map<String, List<String>> prods = new Map<String, List<String>>{
            'DP-ASP6F'  => new List<String>{ 'Aspiration Catheter 6F', 'Neuro', 'N', '09520123000011', '1200' },
            'DP-MC021'  => new List<String>{ 'Microcatheter 021', 'Neuro', 'N', '09520123000028', '450' },
            'DP-COIL3'  => new List<String>{ 'Detachable Coil 3 mm', 'Neuro', 'Y', '09520123000035', '900' },
            'DP-THROMB' => new List<String>{ 'Thrombectomy System', 'Vascular', 'Y', '09520123000042', '6500' },
            'DP-GS8F'   => new List<String>{ 'Guide Sheath 8F', 'Vascular', 'N', '09520123000059', '300' },
            'UNKNOWN'   => new List<String>{ 'Unknown product (unmatched barcode)', 'Neuro', 'N', '', '0' } };
        Map<String, Product2> prod = new Map<String, Product2>();
        for (Product2 p : [SELECT Id, demo_p_Catalog_Number__c FROM Product2 WHERE RecordTypeId = :deviceRt AND demo_p_Catalog_Number__c IN :prods.keySet()]) prod.put(p.demo_p_Catalog_Number__c, p);
        List<Product2> newProd = new List<Product2>();
        for (String c : prods.keySet()) {
            if (prod.containsKey(c)) continue;
            List<String> d = prods.get(c);
            Product2 p = new Product2(Name = d[0], ProductCode = c, IsActive = true, demo_p_Catalog_Number__c = c, demo_p_Segment__c = d[1],
                demo_p_Is_Serialized__c = d[2] == 'Y', demo_p_GTIN__c = String.isBlank(d[3]) ? null : d[3]);
            p.put('RecordTypeId', deviceRt);
            newProd.add(p);
            prod.put(c, p);
        }
        insert newProd;
        Id stdPb = Test.isRunningTest() ? Test.getStandardPricebookId() : [SELECT Id FROM Pricebook2 WHERE IsStandard = true LIMIT 1].Id;
        Set<Id> priced = new Set<Id>();
        for (PricebookEntry e : [SELECT Product2Id FROM PricebookEntry WHERE Pricebook2Id = :stdPb AND Product2Id IN :new Map<Id, Product2>(prod.values()).keySet()]) priced.add(e.Product2Id);
        List<PricebookEntry> pbe = new List<PricebookEntry>();
        for (String c : prods.keySet()) {
            if (!priced.contains(prod.get(c).Id)) pbe.add(new PricebookEntry(Pricebook2Id = stdPb, Product2Id = prod.get(c).Id, UnitPrice = Decimal.valueOf(prods.get(c)[4]), IsActive = true));
        }
        insert pbe;

        // locations
        Map<String, Schema.Location> loc = new Map<String, Schema.Location>();
        for (Schema.Location l : [SELECT Id, Name FROM Location WHERE demo_p_Is_Demo__c = true]) loc.put(l.Name, l);
        List<Schema.Location> newLoc = new List<Schema.Location>();
        Map<String, Schema.Location> want = new Map<String, Schema.Location>{
            'TM Trunk - Tara Mendez'    => new Schema.Location(Name = 'TM Trunk - Tara Mendez', LocationType = 'TRUNK', demo_p_Is_Demo__c = true, demo_p_Rep__c = u.get('dptm')),
            'ATM Trunk - Alex Turner'   => new Schema.Location(Name = 'ATM Trunk - Alex Turner', LocationType = 'TRUNK', demo_p_Is_Demo__c = true, demo_p_Rep__c = u.get('dpatm')),
            'CS Trunk - Casey Shah'     => new Schema.Location(Name = 'CS Trunk - Casey Shah', LocationType = 'TRUNK', demo_p_Is_Demo__c = true, demo_p_Rep__c = u.get('dpcs')),
            'Consignment - Northgate General'       => new Schema.Location(Name = 'Consignment - Northgate General', LocationType = 'CONSIGN', demo_p_Is_Demo__c = true, demo_p_Account__c = hosp.get('HOSP-A').Id),
            'Consignment - Lakeside Medical Center' => new Schema.Location(Name = 'Consignment - Lakeside Medical Center', LocationType = 'CONSIGN', demo_p_Is_Demo__c = true, demo_p_Account__c = hosp.get('HOSP-B').Id),
            'Consignment - Maple Ridge Hospital'    => new Schema.Location(Name = 'Consignment - Maple Ridge Hospital', LocationType = 'CONSIGN', demo_p_Is_Demo__c = true, demo_p_Account__c = hosp.get('HOSP-C').Id) };
        for (String n : want.keySet()) if (!loc.containsKey(n)) { newLoc.add(want.get(n)); loc.put(n, want.get(n)); }
        insert newLoc;

        // 22 stock rows (only when none tagged Seed exist yet); every location holds 1-2 expired rows. Lots / serials carry no hyphens.
        if ([SELECT COUNT() FROM demo_p_Non_Serialized_Product__c WHERE demo_p_Scenario__c = :SEED] == 0) {
            Date t = Date.today();
            insert new List<demo_p_Non_Serialized_Product__c>{
                stock(loc, 'TM Trunk - Tara Mendez', prod, 'DP-ASP6F', 'LASP2401', null, t.addDays(400), 3),
                stock(loc, 'TM Trunk - Tara Mendez', prod, 'DP-MC021', 'LMC2402', null, t.addDays(45), 2),
                stock(loc, 'TM Trunk - Tara Mendez', prod, 'DP-COIL3', null, 'SNCOIL0001', t.addDays(300), 1),
                stock(loc, 'TM Trunk - Tara Mendez', prod, 'DP-THROMB', null, 'SNTH0001', t.addDays(500), 1),
                stock(loc, 'TM Trunk - Tara Mendez', prod, 'DP-GS8F', 'LGS2403', null, t.addDays(250), 4),
                stock(loc, 'ATM Trunk - Alex Turner', prod, 'DP-ASP6F', 'LASP2404', null, t.addDays(220), 2),
                stock(loc, 'ATM Trunk - Alex Turner', prod, 'DP-COIL3', null, 'SNCOIL0002', t.addDays(330), 1),
                stock(loc, 'ATM Trunk - Alex Turner', prod, 'DP-GS8F', 'LGS2405', null, t.addDays(180), 3),
                stock(loc, 'CS Trunk - Casey Shah', prod, 'DP-MC021', 'LMC2406', null, t.addDays(150), 2),
                stock(loc, 'CS Trunk - Casey Shah', prod, 'DP-THROMB', null, 'SNTH0002', t.addDays(-10), 1),
                stock(loc, 'CS Trunk - Casey Shah', prod, 'DP-ASP6F', 'LASP2407', null, t.addDays(365), 2),
                stock(loc, 'Consignment - Northgate General', prod, 'DP-ASP6F', 'LASP2408', null, t.addDays(270), 2),
                stock(loc, 'Consignment - Northgate General', prod, 'DP-COIL3', null, 'SNCOIL0003', t.addDays(120), 1),
                stock(loc, 'Consignment - Lakeside Medical Center', prod, 'DP-GS8F', 'LGS2409', null, t.addDays(200), 2),
                stock(loc, 'Consignment - Maple Ridge Hospital', prod, 'DP-MC021', 'LMC2410', null, t.addDays(310), 2),
                // expired (CS trunk's is SNTH0002 above)
                stock(loc, 'TM Trunk - Tara Mendez', prod, 'DP-GS8F', 'LGS2311', null, t.addDays(-20), 1),
                stock(loc, 'ATM Trunk - Alex Turner', prod, 'DP-THROMB', null, 'SNTH0003', t.addDays(-15), 1),
                stock(loc, 'ATM Trunk - Alex Turner', prod, 'DP-MC021', 'LMC2312', null, t.addDays(-40), 1),
                stock(loc, 'Consignment - Northgate General', prod, 'DP-MC021', 'LMC2313', null, t.addDays(-45), 1),
                stock(loc, 'Consignment - Lakeside Medical Center', prod, 'DP-COIL3', null, 'SNCOIL0004', t.addDays(-5), 1),
                stock(loc, 'Consignment - Lakeside Medical Center', prod, 'DP-ASP6F', 'LASP2314', null, t.addDays(-60), 1),
                stock(loc, 'Consignment - Maple Ridge Hospital', prod, 'DP-COIL3', null, 'SNCOIL0005', t.addDays(-25), 1)
            };
        }
        System.debug(LoggingLevel.INFO, 'demo_p seedData: ' + newAcc.size() + ' hospitals, ' + atm.size() + ' team members, ' + newProd.size() + ' products, ' + newLoc.size() + ' locations');
    }

    static demo_p_Non_Serialized_Product__c stock(Map<String, Schema.Location> loc, String locName, Map<String, Product2> prod, String catalog,
                                                  String lot, String serial, Date expiry, Integer qty) {
        return new demo_p_Non_Serialized_Product__c(demo_p_Location__c = loc.get(locName).Id, demo_p_Product__c = prod.get(catalog).Id,
            demo_p_Lot_Number__c = lot, demo_p_Serial_Number__c = serial, demo_p_Expiration_Date__c = expiry, demo_p_Quantity__c = qty,
            demo_p_Scenario__c = SEED);
    }

    public class SeedException extends Exception {}
}

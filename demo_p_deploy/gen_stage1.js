// Generates Stage 1 object/field/RT metadata (source format) under force-app/demo_p/main/default
const fs = require('fs'); const path = require('path');
const ROOT = process.env.DEMO_P_OUT || 'C:/Users/HemanthKoti/Documents/LifeScience Demo/force-app/demo_p/main/default';
const H = '<?xml version="1.0" encoding="UTF-8"?>\n';
const NS = 'xmlns="http://soap.sforce.com/2006/04/metadata"';
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
function w(p, s) { const f = path.join(ROOT, p); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, s); }
const DESC = 'demo_p lightweight FIM demo';

function field(obj, f) {
  let x = `${H}<CustomField ${NS}>\n    <fullName>${f.api}</fullName>\n    <label>${esc(f.label)}</label>\n    <description>${esc(f.desc || DESC)}</description>\n`;
  switch (f.type) {
    case 'Text': x += `    <type>Text</type>\n    <length>${f.len}</length>\n    <required>false</required>\n` +
      (f.ext ? '    <externalId>true</externalId>\n' : '    <externalId>false</externalId>\n') +
      (f.unique ? '    <unique>true</unique>\n    <caseSensitive>false</caseSensitive>\n' : '    <unique>false</unique>\n'); break;
    case 'Number': x += `    <type>Number</type>\n    <precision>${f.p}</precision>\n    <scale>${f.s || 0}</scale>\n    <required>false</required>\n    <externalId>false</externalId>\n    <unique>false</unique>\n` +
      (f.def !== undefined ? `    <defaultValue>${f.def}</defaultValue>\n` : ''); break;
    case 'Checkbox': x += `    <type>Checkbox</type>\n    <defaultValue>${f.def ? 'true' : 'false'}</defaultValue>\n`; break;
    case 'Date': case 'DateTime': x += `    <type>${f.type}</type>\n    <required>false</required>\n`; break;
    case 'LongTextArea': x += `    <type>LongTextArea</type>\n    <length>${f.len}</length>\n    <visibleLines>${f.lines || 6}</visibleLines>\n`; break;
    case 'Lookup': x += `    <type>Lookup</type>\n    <referenceTo>${f.to}</referenceTo>\n    <relationshipName>${f.rel}</relationshipName>\n    <relationshipLabel>${esc(f.relLabel || f.rel)}</relationshipLabel>\n    <required>${f.req ? 'true' : 'false'}</required>\n` +
      (f.req ? '' : '    <deleteConstraint>SetNull</deleteConstraint>\n'); break;
    case 'Picklist': x += `    <type>Picklist</type>\n    <required>false</required>\n    <valueSet>\n        <restricted>true</restricted>\n        <valueSetDefinition>\n            <sorted>false</sorted>\n` +
      f.values.map((v, i) => `            <value>\n                <fullName>${esc(v)}</fullName>\n                <default>${(f.def ? f.def === v : false) ? 'true' : 'false'}</default>\n                <label>${esc(v)}</label>\n            </value>\n`).join('') +
      `        </valueSetDefinition>\n    </valueSet>\n`; break;
    case 'FormulaCheckbox': x += `    <type>Checkbox</type>\n    <formula>${esc(f.formula)}</formula>\n    <formulaTreatBlanksAs>BlankAsZero</formulaTreatBlanksAs>\n`; break;
    case 'FormulaNumber': x += `    <type>Number</type>\n    <precision>${f.p || 6}</precision>\n    <scale>0</scale>\n    <formula>${esc(f.formula)}</formula>\n    <formulaTreatBlanksAs>BlankAsZero</formulaTreatBlanksAs>\n`; break;
    case 'FormulaText': x += `    <type>Text</type>\n    <formula>${esc(f.formula)}</formula>\n    <formulaTreatBlanksAs>BlankAsZero</formulaTreatBlanksAs>\n`; break;
    default: throw new Error('type ' + f.type);
  }
  x += '</CustomField>\n';
  w(`objects/${obj}/fields/${f.api}.field-meta.xml`, x);
}
function rt(obj, api, label, picklists) {
  let x = `${H}<RecordType ${NS}>\n    <fullName>${api}</fullName>\n    <active>true</active>\n    <label>${esc(label)}</label>\n    <description>${DESC}</description>\n`;
  for (const [fld, vals, def] of (picklists || [])) {
    x += `    <picklistValues>\n        <picklist>${fld}</picklist>\n` + vals.map(v => `        <values>\n            <fullName>${esc(v)}</fullName>\n            <default>${v === def ? 'true' : 'false'}</default>\n        </values>\n`).join('') + '    </picklistValues>\n';
  }
  x += '</RecordType>\n';
  w(`objects/${obj}/recordTypes/${api}.recordType-meta.xml`, x);
}
function customObject(api, label, plural, nameField, sharing, extra) {
  w(`objects/${api}/${api}.object-meta.xml`, `${H}<CustomObject ${NS}>
    <label>${esc(label)}</label>
    <pluralLabel>${esc(plural)}</pluralLabel>
    <description>${DESC}</description>
    <nameField>
        <label>${esc(nameField.label)}</label>
        <type>AutoNumber</type>
        <displayFormat>${nameField.format}</displayFormat>
        <startingNumber>1</startingNumber>
    </nameField>
    <deploymentStatus>Deployed</deploymentStatus>
    <sharingModel>${sharing}</sharingModel>
    <externalSharingModel>Private</externalSharingModel>
    <enableActivities>false</enableActivities>
    <enableBulkApi>true</enableBulkApi>
    <enableFeeds>false</enableFeeds>
    <enableHistory>false</enableHistory>
    <enableReports>true</enableReports>
    <enableSearch>true</enableSearch>
    <enableSharing>true</enableSharing>
    <enableStreamingApi>true</enableStreamingApi>
    <allowInChatterGroups>false</allowInChatterGroups>
    <compactLayoutAssignment>SYSTEM</compactLayoutAssignment>
${extra || ''}</CustomObject>
`);
}

const REASONS = ['Invoice at Best Price - Charge', 'Opened/Unused - No Charge', 'Complaint - Charge', 'Complaint - No Charge', 'Demo In Field (Non-sterile use)', 'Evaluation - No Charge'];
const ESS_STATUS = ['New', 'Incomplete', 'Submitted', 'PO Pending', 'PO Processed', 'ESS Closed', 'Discard'];
const AUDIT_STATUS = ['New', 'In Progress', 'Submitted', 'Discrepancy', 'Completed', 'No Scan Submitted'];
const APPROVAL = ['Not Required', 'Pending', 'Approved', 'Rejected'];
const NSP = 'demo_p_Non_Serialized_Product__c';

// ---------- Account ----------
field('Account', { api: 'demo_p_Hospital_Code__c', label: 'Hospital Code', type: 'Text', len: 20 });
rt('Account', 'demo_p_Hospital', 'FIM Hospital');
// ---------- Product2 ----------
field('Product2', { api: 'demo_p_GTIN__c', label: 'GTIN', type: 'Text', len: 14 });
field('Product2', { api: 'demo_p_Catalog_Number__c', label: 'Catalog Number', type: 'Text', len: 40 });
field('Product2', { api: 'demo_p_Segment__c', label: 'Segment', type: 'Picklist', values: ['Neuro', 'Vascular'] });
field('Product2', { api: 'demo_p_Is_Serialized__c', label: 'Serialized', type: 'Checkbox' });
rt('Product2', 'demo_p_Device', 'Device', [['demo_p_Segment__c', ['Neuro', 'Vascular']]]);
// ---------- Location ----------
field('Location', { api: 'demo_p_Is_Demo__c', label: 'FIM Demo Location', type: 'Checkbox' });
field('Location', { api: 'demo_p_Account__c', label: 'Hospital', type: 'Lookup', to: 'Account', rel: 'demo_p_Locations', relLabel: 'FIM Demo Locations' });
field('Location', { api: 'demo_p_Rep__c', label: 'Rep', type: 'Lookup', to: 'User', rel: 'demo_p_Trunks', relLabel: 'FIM Demo Trunks' });
// ---------- Visit ----------
rt('Visit', 'demo_p_ESS', 'ESS', [['demo_p_ESS_Status__c', ESS_STATUS, 'New']]);
rt('Visit', 'demo_p_Audit', 'Audit', [['demo_p_Audit_Status__c', AUDIT_STATUS, 'New'], ['demo_p_Audit_Type__c', ['Consignment', 'Trunk']]]);
field('Visit', { api: 'demo_p_ESS_Status__c', label: 'ESS Status', type: 'Picklist', values: ESS_STATUS });
field('Visit', { api: 'demo_p_Approval_Lines_Pending__c', label: 'Lines Awaiting Approval', type: 'Number', p: 3 });
field('Visit', { api: 'demo_p_Approver__c', label: 'Approver', type: 'Lookup', to: 'User', rel: 'demo_p_Approver_Visits', relLabel: 'ESS To Approve' });
field('Visit', { api: 'demo_p_SAP_Log__c', label: 'Sent to SAP', type: 'LongTextArea', len: 5000 });
field('Visit', { api: 'demo_p_Audit_Status__c', label: 'Audit Status', type: 'Picklist', values: AUDIT_STATUS });
field('Visit', { api: 'demo_p_Audit_Type__c', label: 'Audit Type', type: 'Picklist', values: ['Consignment', 'Trunk'] });
field('Visit', { api: 'demo_p_Due_Date__c', label: 'Due Date', type: 'Date' });
// ESS visit date as entered on the New ESS form (date only, so it never shifts with time zones; PlannedVisitStartTime keeps the platform's required datetime)
field('Visit', { api: 'demo_p_Visit_Date__c', label: 'Visit Date', type: 'Date' });
field('Visit', { api: 'demo_p_First_Scan_On__c', label: 'First Scan On', type: 'DateTime' });
field('Visit', { api: 'demo_p_Started_Offline__c', label: 'Started Offline', type: 'Checkbox' });
field('Visit', { api: 'demo_p_Submitted_Offline__c', label: 'Submitted Offline', type: 'Checkbox' });
field('Visit', { api: 'demo_p_Submitted_On__c', label: 'Submitted On', type: 'DateTime' });
field('Visit', { api: 'demo_p_Order__c', label: 'ESS Order', type: 'Lookup', to: 'Order', rel: 'demo_p_ESS_Visits', relLabel: 'ESS Visits' });
field('Visit', { api: 'demo_p_Scenario__c', label: 'Scenario', type: 'Text', len: 40 });
// List-view column for the visit type: no list-view token for the standard VisitTypeId (-> WorkType) resolves, and formulas
// can't span VisitType ("Field VisitType does not exist"). So: match the Id against our two WorkTypes (Ids in demo_p_Settings__c,
// names fixed by the setup script, 01_Foundation). Read-only for everyone (formula FLS in gen_stage2).
field('Visit', { api: 'demo_p_Visit_Type_Name__c', label: 'Visit Type', type: 'FormulaText',
  formula: "IF(CASESAFEID(VisitTypeId) = $Setup.demo_p_Settings__c.demo_p_ESS_WorkType_Id__c, 'Electronic Sticker Sheet', " +
    "IF(CASESAFEID(VisitTypeId) = $Setup.demo_p_Settings__c.demo_p_Audit_WorkType_Id__c, 'Inventory Audit', ''))",
  desc: 'demo_p lightweight FIM demo: name of the Visit Type (our ESS / audit WorkTypes, Ids from FIM Demo Settings), for list views' });
// New Form (ESS create) optional fields, rep-editable
field('Visit', { api: 'demo_p_Form_Type__c', label: 'Type', type: 'Text', len: 255 });
field('Visit', { api: 'demo_p_Notes__c', label: 'Notes', type: 'LongTextArea', len: 32768, lines: 4 });
field('Visit', { api: 'demo_p_Patient_Details__c', label: 'Patient Details', type: 'LongTextArea', len: 32768, lines: 4 });
// ESS authorization signature (Submit tab, optional; all three set together with the image). Written by the hub's one submit
// updateRecord (an offline draft), read by the PDF (demo_p_EssPdf). The image is a trimmed, downscaled PNG data URL (a few KB);
// it stays off the layouts (too big for a detail field).
field('Visit', { api: 'demo_p_Signature__c', label: 'Signature', type: 'LongTextArea', len: 131072, lines: 3,
  desc: 'demo_p lightweight FIM demo: ESS authorization signature, PNG data URL (data:image/png;base64,...)' });
field('Visit', { api: 'demo_p_Signed_By__c', label: 'Signed By', type: 'Text', len: 120 });
field('Visit', { api: 'demo_p_Signer_Title__c', label: 'Signer Title', type: 'Text', len: 120 });
field('Visit', { api: 'demo_p_Signed_On__c', label: 'Signed On', type: 'DateTime' });
// ---------- Order ----------
rt('Order', 'demo_p_ESS', 'ESS', [['Status', ['Draft', 'Activated'], 'Draft']]);
field('Order', { api: 'demo_p_Visit__c', label: 'ESS Visit', type: 'Lookup', to: 'Visit', rel: 'demo_p_ESS_Orders', relLabel: 'ESS Orders' });
// ---------- OrderItem ----------
field('OrderItem', { api: 'demo_p_Stock_Owner__c', label: 'Stock From', type: 'Lookup', to: 'User', rel: 'demo_p_ESS_Lines_Stock', relLabel: 'ESS Lines From My Stock' });
field('OrderItem', { api: 'demo_p_Stock__c', label: 'Stock Row', type: 'Lookup', to: NSP, rel: 'demo_p_ESS_Lines', relLabel: 'ESS Lines' });
field('OrderItem', { api: 'demo_p_Lot_Number__c', label: 'Lot Number', type: 'Text', len: 40 });
field('OrderItem', { api: 'demo_p_Serial_Number__c', label: 'Serial Number', type: 'Text', len: 40 });
field('OrderItem', { api: 'demo_p_Expiration_Date__c', label: 'Expiration Date', type: 'Date' });
field('OrderItem', { api: 'demo_p_Reason__c', label: 'Reason for Charge', type: 'Picklist', values: REASONS, def: REASONS[0] });
field('OrderItem', { api: 'demo_p_Replenish__c', label: 'Replenish', type: 'Checkbox' });
field('OrderItem', { api: 'demo_p_Needs_Approval__c', label: 'Needs AD Approval', type: 'FormulaCheckbox',
  formula: "AND(demo_p_Replenish__c, OR(ISPICKVAL(demo_p_Reason__c, 'Opened/Unused - No Charge'), ISPICKVAL(demo_p_Reason__c, 'Demo In Field (Non-sterile use)'), ISPICKVAL(demo_p_Reason__c, 'Evaluation - No Charge')))" });
field('OrderItem', { api: 'demo_p_Approval_Status__c', label: 'Approval Status', type: 'Picklist', values: APPROVAL });
field('OrderItem', { api: 'demo_p_Approval_Comment__c', label: 'Approval Comment', type: 'Text', len: 255 });
field('OrderItem', { api: 'demo_p_Not_In_Stock__c', label: 'Not In Trunk', type: 'Checkbox' });
field('OrderItem', { api: 'demo_p_Client_Key__c', label: 'Client Key', type: 'Text', len: 36, ext: true, unique: true });
// ---------- ProductRequest / line ----------
rt('ProductRequest', 'demo_p_Replenishment', 'FIM Replenishment', [['Status', ['Submitted', 'In Progress', 'Received', 'Cancelled'], 'Submitted']]);
rt('ProductRequestLineItem', 'demo_p_Replenishment', 'FIM Replenishment', [['Status', ['Submitted', 'In Progress', 'Received', 'Cancelled'], 'Submitted']]);
field('ProductRequest', { api: 'demo_p_Visit__c', label: 'ESS Visit', type: 'Lookup', to: 'Visit', rel: 'demo_p_Replenishments', relLabel: 'Replenishments' });
// My Delivery (10_My_Delivery.md): step dates and the carrier tracking number. Set by demo_p_ReplenishmentService ship() / receive()
// only (server-only FLS in gen_stage2: everyone reads, nobody edits in the UI).
field('ProductRequest', { api: 'demo_p_Shipped_On__c', label: 'Shipped On', type: 'DateTime' });
field('ProductRequest', { api: 'demo_p_Delivered_On__c', label: 'Delivered On', type: 'DateTime' });
field('ProductRequest', { api: 'demo_p_Tracking_Number__c', label: 'Tracking Number', type: 'Text', len: 40,
  desc: 'demo_p lightweight FIM demo: carrier (FedEx) tracking number, digits only, entered by Back Office at Ship' });
field('ProductRequestLineItem', { api: 'demo_p_Order_Product__c', label: 'ESS Line', type: 'Lookup', to: 'OrderItem', rel: 'demo_p_Replenishment_Lines', relLabel: 'Replenishment Lines' });

// ---------- Non Serialized Product ----------
customObject(NSP, 'Non Serialized Product', 'Non Serialized Products', { label: 'Stock Row', format: 'NSP-{0000}' }, 'Private');
field(NSP, { api: 'demo_p_Location__c', label: 'Location', type: 'Lookup', to: 'Location', rel: 'demo_p_Stock_Rows', relLabel: 'Non Serialized Products', req: false });
field(NSP, { api: 'demo_p_Product_Item__c', label: 'Product Item', type: 'Lookup', to: 'ProductItem', rel: 'demo_p_Stock_Rows', relLabel: 'Non Serialized Products' });
field(NSP, { api: 'demo_p_Product__c', label: 'Product', type: 'Lookup', to: 'Product2', rel: 'demo_p_Stock_Rows', relLabel: 'Non Serialized Products' });
field(NSP, { api: 'demo_p_Lot_Number__c', label: 'Lot Number', type: 'Text', len: 40 });
field(NSP, { api: 'demo_p_Serial_Number__c', label: 'Serial Number', type: 'Text', len: 40 });
field(NSP, { api: 'demo_p_Expiration_Date__c', label: 'Expiration Date', type: 'Date' });
field(NSP, { api: 'demo_p_Quantity__c', label: 'Quantity', type: 'Number', p: 5, def: 1 });
field(NSP, { api: 'demo_p_Expiry_Band__c', label: 'Expiry Band', type: 'FormulaText',
  formula: "IF(ISBLANK(demo_p_Expiration_Date__c), 'OK', IF(demo_p_Expiration_Date__c < TODAY(), 'Expired', IF(demo_p_Expiration_Date__c - TODAY() <= BLANKVALUE($Setup.demo_p_Settings__c.demo_p_Expiring_Days__c, 90), 'Expiring', 'OK')))" });
field(NSP, { api: 'demo_p_Scenario__c', label: 'Scenario', type: 'Text', len: 40 });
// Product Code column of the Location page's Inventory list (a related list can't show demo_p_Product__r.ProductCode directly)
field(NSP, { api: 'demo_p_Product_Code__c', label: 'Product Code', type: 'FormulaText', formula: 'demo_p_Product__r.ProductCode' });

// ---------- Audit Line ----------
const SL = 'demo_p_Scan_Line__c';
customObject(SL, 'Audit Line', 'Audit Lines', { label: 'Audit Line', format: 'AL-{00000}' }, 'Private');
field(SL, { api: 'demo_p_Visit__c', label: 'Audit', type: 'Lookup', to: 'Visit', rel: 'demo_p_Audit_Lines', relLabel: 'Audit Lines' });
field(SL, { api: 'demo_p_Row_Type__c', label: 'Row Type', type: 'Picklist', values: ['Scan', 'Tally'], def: 'Scan' });
field(SL, { api: 'demo_p_Product__c', label: 'Product', type: 'Lookup', to: 'Product2', rel: 'demo_p_Audit_Lines', relLabel: 'Audit Lines' });
field(SL, { api: 'demo_p_Stock__c', label: 'Stock Row', type: 'Lookup', to: NSP, rel: 'demo_p_Audit_Lines', relLabel: 'Audit Lines' });
field(SL, { api: 'demo_p_Lot_Number__c', label: 'Lot Number', type: 'Text', len: 40 });
field(SL, { api: 'demo_p_Serial_Number__c', label: 'Serial Number', type: 'Text', len: 40 });
field(SL, { api: 'demo_p_Expiration_Date__c', label: 'Expiration Date', type: 'Date' });
field(SL, { api: 'demo_p_Quantity__c', label: 'Quantity', type: 'Number', p: 5, def: 1 });
field(SL, { api: 'demo_p_Capture_Method__c', label: 'Capture Method', type: 'Picklist', values: ['Camera', 'Scanner', 'Manual'] });
field(SL, { api: 'demo_p_Scanned__c', label: 'Scanned', type: 'Number', p: 5 });
field(SL, { api: 'demo_p_Expected__c', label: 'Expected', type: 'Number', p: 5 });
field(SL, { api: 'demo_p_Accounted__c', label: 'Accounted', type: 'Number', p: 5 });
field(SL, { api: 'demo_p_Recon__c', label: 'Recon', type: 'Number', p: 5, def: 0 });
field(SL, { api: 'demo_p_Diff__c', label: 'Diff', type: 'FormulaNumber', p: 6,
  formula: 'demo_p_Scanned__c + demo_p_Accounted__c + demo_p_Recon__c - demo_p_Expected__c' });
field(SL, { api: 'demo_p_Is_Expired__c', label: 'Expired', type: 'Checkbox' });
field(SL, { api: 'demo_p_Client_Key__c', label: 'Client Key', type: 'Text', len: 36, ext: true, unique: true });

// ---------- ESS Co-Owner ----------
const CO = 'demo_p_ESS_Co_Owner__c';
customObject(CO, 'ESS Co-Owner', 'ESS Co-Owners', { label: 'ESS Co-Owner', format: 'COW-{0000}' }, 'Read');
field(CO, { api: 'demo_p_Visit__c', label: 'ESS', type: 'Lookup', to: 'Visit', rel: 'demo_p_Co_Owners', relLabel: 'ESS Co-Owners' });
field(CO, { api: 'demo_p_User__c', label: 'Co-Owner', type: 'Lookup', to: 'User', rel: 'demo_p_Co_Owned_ESS', relLabel: 'Co-Owned ESS' });
field(CO, { api: 'demo_p_Unique_Key__c', label: 'Unique Key', type: 'Text', len: 40, unique: true });

// ---------- Settings (hierarchy custom setting) ----------
w('objects/demo_p_Settings__c/demo_p_Settings__c.object-meta.xml', `${H}<CustomObject ${NS}>
    <label>FIM Demo Settings</label>
    <description>${DESC}</description>
    <customSettingsType>Hierarchy</customSettingsType>
    <enableFeeds>false</enableFeeds>
    <visibility>Public</visibility>
</CustomObject>
`);
const S = 'demo_p_Settings__c';
field(S, { api: 'demo_p_Triggers_On__c', label: 'Triggers On', type: 'Checkbox', def: true });
field(S, { api: 'demo_p_Expiring_Days__c', label: 'Expiring Days', type: 'Number', p: 3, def: 90 });
field(S, { api: 'demo_p_Back_Office_User__c', label: 'Back Office User Id', type: 'Text', len: 18 });
field(S, { api: 'demo_p_ESS_WorkType_Id__c', label: 'ESS WorkType Id', type: 'Text', len: 18 });
field(S, { api: 'demo_p_Audit_WorkType_Id__c', label: 'Audit WorkType Id', type: 'Text', len: 18 });
field(S, { api: 'demo_p_Scenario_Run__c', label: 'Scenario Run', type: 'Number', p: 2, def: 0 });

// ---------- Custom notification type ----------
w('notificationtypes/demo_p_Field_Inventory.notiftype-meta.xml', `${H}<CustomNotificationType ${NS}>
    <customNotifTypeName>Field Inventory</customNotifTypeName>
    <description>${DESC}</description>
    <desktop>true</desktop>
    <masterLabel>Field Inventory</masterLabel>
    <mobile>true</mobile>
</CustomNotificationType>
`);
console.log('stage1 metadata generated');

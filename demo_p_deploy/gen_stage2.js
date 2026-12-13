// Stage 2: roles, custom permissions, permission sets, profiles, layouts, record pages, tabs, app, sharing rule
const fs = require('fs'); const path = require('path');
const ROOT = process.env.DEMO_P_OUT || 'C:/Users/HemanthKoti/Documents/LifeScience Demo/force-app/demo_p/main/default';
const H = '<?xml version="1.0" encoding="UTF-8"?>\n';
const NS = 'xmlns="http://soap.sforce.com/2006/04/metadata"';
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function w(p, s) { const f = path.join(ROOT, p); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, s); }
const DESC = 'demo_p lightweight FIM demo';
const tag = (n, v) => `<${n}>${esc(v)}</${n}>`;

// ---------- read our fields from Stage 1 output ----------
const objDir = path.join(ROOT, 'objects');
const fields = []; // {obj, api, formula, required}
for (const obj of fs.readdirSync(objDir)) {
  const fd = path.join(objDir, obj, 'fields'); if (!fs.existsSync(fd)) continue;
  for (const f of fs.readdirSync(fd)) {
    const x = fs.readFileSync(path.join(fd, f), 'utf8');
    if (obj === 'demo_p_Settings__c') continue;
    fields.push({ obj, api: f.replace('.field-meta.xml', ''), formula: x.includes('<formula>'), required: x.includes('<required>true</required>') });
  }
}
const fqn = f => `${f.obj}.${f.api}`;

// ---------- roles ----------
function role(api, label, parent) {
  w(`roles/${api}.role-meta.xml`, `${H}<Role ${NS}>
    <caseAccessLevel>None</caseAccessLevel>
    <contactAccessLevel>None</contactAccessLevel>
    <description>${DESC}</description>
    <mayForecastManagerShare>false</mayForecastManagerShare>
    <name>${esc(label)}</name>
    <opportunityAccessLevel>None</opportunityAccessLevel>
${parent ? `    <parentRole>${parent}</parentRole>\n` : ''}</Role>
`);
}
role('demo_p_AD', 'FIM Area Director');
role('demo_p_TM', 'FIM Territory Manager', 'demo_p_AD');
role('demo_p_ATM', 'FIM Associate TM', 'demo_p_AD');
role('demo_p_CS', 'FIM Clinical Specialist', 'demo_p_AD');
role('demo_p_Back_Office', 'FIM Back Office');

// ---------- custom permissions ----------
const CPERMS = { demo_p_Field_Rep: 'FIM Field Rep', demo_p_Approver: 'FIM Approver', demo_p_Back_Office: 'FIM Back Office',
  demo_p_Admin: 'FIM Back Office Admin', demo_p_Recon: 'FIM Recon', demo_p_Recon_Admin: 'FIM Recon Admin' };
for (const [api, label] of Object.entries(CPERMS)) {
  w(`customPermissions/${api}.customPermission-meta.xml`, `${H}<CustomPermission ${NS}>
    <label>${esc(label)}</label>
    <description>${DESC}</description>
    <isLicensed>false</isLicensed>
</CustomPermission>
`);
}

// ---------- permission sets ----------
const READ_OBJS = ['WorkType', 'Pricebook2', 'Contact', 'Account', 'Product2', 'Location', 'ProductItem', 'Visit', 'Order', 'ProductRequest', 'ProductRequestLineItem',
  'demo_p_Non_Serialized_Product__c', 'demo_p_Scan_Line__c', 'demo_p_ESS_Co_Owner__c'];
const CUSTOM_TABS = ['demo_p_Trunk_Inventory', 'demo_p_Hospital_Inventory', 'demo_p_Non_Serialized_Product__c', 'demo_p_My_Delivery'];
// Managed packages' own triggers on OrderItem run WITH SECURITY_ENFORCED queries as the rep (found from debug logs): read-only access
// Billing / CPQ triggers on OrderItem query Product2/Order/OrderItem fields as the rep (WITH SECURITY_ENFORCED, and they read fields
// they only query when visible). Read-only access to all their fields; list from describe (managed_read_fields.json).
const MANAGED = JSON.parse(fs.readFileSync(path.join(__dirname, 'managed_read_fields.json'), 'utf8'));
const MANAGED_READ_FIELDS = MANAGED.fields;
const MANAGED_READ_OBJS = MANAGED.objs;
const CLASSES = ['demo_p_InventoryController', 'demo_p_EssController', 'demo_p_EssCreateController',
  'demo_p_EssApprovalController', 'demo_p_EssBackOfficeController', 'demo_p_ReplenishmentController',
  'demo_p_AuditController', 'demo_p_AuditTallyController', 'demo_p_AuditCreateController', 'demo_p_HospitalSummaryController',
  'demo_p_EssPdfController', 'demo_p_AuditPdfController', 'demo_p_DeliveryController'];
// Visualforce pages: the ESS PDF (demo_p_EssPdfJob renders it as the rep who submitted, after sync too) and the Audit Report PDF;
// every demo_p user can open both (user decision 2026-12-13).
const PAGES = ['demo_p_AuditPdf', 'demo_p_EssPdf'];
const APPROVAL_FIELDS = ['OrderItem.demo_p_Approval_Status__c', 'OrderItem.demo_p_Approval_Comment__c'];
const RECON_FIELDS = ['demo_p_Scan_Line__c.demo_p_Recon__c'];
const SERVER_ONLY = new Set(['Visit.demo_p_Approval_Lines_Pending__c', 'Visit.demo_p_Approver__c', 'Visit.demo_p_SAP_Log__c',
  'Visit.demo_p_Submitted_On__c', 'OrderItem.demo_p_Not_In_Stock__c', 'demo_p_Scan_Line__c.demo_p_Expected__c',
  'demo_p_Scan_Line__c.demo_p_Accounted__c', 'demo_p_Scan_Line__c.demo_p_Scanned__c', 'demo_p_Scan_Line__c.demo_p_Is_Expired__c',
  'demo_p_ESS_Co_Owner__c.demo_p_Unique_Key__c', 'demo_p_Non_Serialized_Product__c.demo_p_Product_Item__c',
  // My Delivery: set by demo_p_ReplenishmentService ship() / receive() only (Back Office types the tracking number into the Ship step)
  'ProductRequest.demo_p_Shipped_On__c', 'ProductRequest.demo_p_Delivered_On__c', 'ProductRequest.demo_p_Tracking_Number__c']);

function objPerm(obj, p) {
  return `    <objectPermissions>
        <allowCreate>${!!p.c}</allowCreate>
        <allowDelete>${!!p.d}</allowDelete>
        <allowEdit>${!!p.e}</allowEdit>
        <allowRead>true</allowRead>
        <modifyAllRecords>false</modifyAllRecords>
        <object>${obj}</object>
        <viewAllRecords>${!!p.va}</viewAllRecords>
    </objectPermissions>
`;
}
function fieldPerm(name, editable) {
  return `    <fieldPermissions>
        <editable>${editable}</editable>
        <field>${name}</field>
        <readable>true</readable>
    </fieldPermissions>
`;
}
const pageAccess = p => `    <pageAccesses>
        <apexPage>${p}</apexPage>
        <enabled>true</enabled>
    </pageAccesses>
`;
function permSet(api, label, opts) {
  let x = `${H}<PermissionSet ${NS}>\n    <label>${esc(label)}</label>\n    <description>${DESC}</description>\n    <hasActivationRequired>false</hasActivationRequired>\n`;
  for (const c of (opts.classes || [])) x += `    <classAccesses>\n        <apexClass>${c}</apexClass>\n        <enabled>true</enabled>\n    </classAccesses>\n`;
  for (const c of (opts.cperms || [])) x += `    <customPermissions>\n        <enabled>true</enabled>\n        <name>${c}</name>\n    </customPermissions>\n`;
  for (const [name, ed] of (opts.fields || [])) x += fieldPerm(name, ed);
  const objs = Object.assign({}, opts.objs || {});
  if (objs.Visit && !objs.Location) objs.Location = {};
  if (objs.Visit && objs.Visit.va) objs.Location = Object.assign({}, objs.Location, { va: 1 });
  if (objs.ProductItem && !objs.Product2) objs.Product2 = {};
  for (const [obj, p] of Object.entries(objs).sort()) x += objPerm(obj, p);
  for (const p of (opts.pages || [])) x += pageAccess(p);
  for (const t of (opts.tabs || [])) x += `    <tabSettings>\n        <tab>${t}</tab>\n        <visibility>Visible</visibility>\n    </tabSettings>\n`;
  for (const t of (opts.hiddenTabs || [])) x += `    <tabSettings>
        <tab>${t}</tab>
        <visibility>None</visibility>
    </tabSettings>
`;
  for (const u of (opts.uperms || [])) x += `    <userPermissions>\n        <enabled>true</enabled>\n        <name>${u}</name>\n    </userPermissions>\n`;
  x += '</PermissionSet>\n';
  w(`permissionsets/${api}.permissionset-meta.xml`, x);
}
const flsFields = fields.filter(f => !f.required);
permSet('demo_p_Base', 'FIM Demo Base', {
  classes: CLASSES,
  pages: PAGES,
  fields: [...flsFields.map(f => [fqn(f), false]), ...MANAGED_READ_FIELDS.map(f => [f, false])],
  objs: Object.fromEntries([...READ_OBJS, ...MANAGED_READ_OBJS].map(o => [o, {}])),
  tabs: [],
  hiddenTabs: ['demo_p_Non_Serialized_Product__c'],
  // Industries 'Visits' user permission: without it Lightning hides the Visit tab and won't open Visit pages (Apex works either way).
  // Needs the Industries Visit licence, which the seed assigns to every demo_p user.
  // ApiEnabled: the Salesforce mobile app (and briefcase priming) need API access; without it the phone login fails silently.
  uperms: ['ApiEnabled', 'ManageIndustriesVisit'],
});
// My Inventory / Hospital Inventory: reps and AD only (not Back Office)
const INVENTORY_TABS = ['demo_p_Trunk_Inventory', 'demo_p_Hospital_Inventory'];
const repEditable = flsFields.filter(f => !f.formula && !SERVER_ONLY.has(fqn(f)) && !APPROVAL_FIELDS.includes(fqn(f)) && !RECON_FIELDS.includes(fqn(f)));
const repOpts = label => ({
  cperms: ['demo_p_Field_Rep'],
  fields: repEditable.map(f => [fqn(f), true]),
  objs: { Visit: { c: 1, e: 1 }, Order: { c: 1, e: 1 }, ProductRequest: { c: 1 }, ProductRequestLineItem: { c: 1 },
    demo_p_Scan_Line__c: { c: 1, e: 1, d: 1 }, demo_p_Non_Serialized_Product__c: { e: 1 }, demo_p_ESS_Co_Owner__c: { c: 1 } },
  tabs: [...INVENTORY_TABS, 'demo_p_New_ESS', 'demo_p_My_Delivery'],
});
permSet('demo_p_TM', 'FIM Territory Manager', repOpts());
permSet('demo_p_ATM', 'FIM Associate TM', repOpts());
permSet('demo_p_CS', 'FIM Clinical Specialist', repOpts());
permSet('demo_p_AD', 'FIM Area Director', {
  cperms: ['demo_p_Approver'],
  fields: APPROVAL_FIELDS.map(f => [f, true]),
  objs: { Visit: { e: 1 }, Order: { e: 1 } },
  tabs: INVENTORY_TABS,
});
const VA = { va: 1 };
permSet('demo_p_BO', 'FIM Back Office', {
  cperms: ['demo_p_Back_Office'],
  fields: [['Visit.demo_p_ESS_Status__c', true], ...APPROVAL_FIELDS.map(f => [f, true])],
  objs: { Visit: { e: 1, va: 1 }, Order: { e: 1, va: 1 }, ProductRequest: { e: 1, va: 1 }, ProductRequestLineItem: { e: 1, va: 1 },
    Location: VA, ProductItem: VA, demo_p_Non_Serialized_Product__c: { e: 1, va: 1 }, demo_p_Scan_Line__c: VA, demo_p_ESS_Co_Owner__c: VA },
});
permSet('demo_p_BO_Admin', 'FIM Back Office Admin', { cperms: ['demo_p_Admin'] });
permSet('demo_p_Recon', 'FIM Recon', {
  cperms: ['demo_p_Recon'],
  fields: [...RECON_FIELDS.map(f => [f, true]), ['Visit.demo_p_Audit_Status__c', true]],
  objs: { Visit: { e: 1, va: 1 }, demo_p_Scan_Line__c: { e: 1, va: 1 } },
});
permSet('demo_p_Recon_Admin', 'FIM Recon Admin', { cperms: ['demo_p_Recon_Admin'], objs: { Visit: { c: 1, e: 1, va: 1 } } });

// ---------- layouts ----------
// opts.relatedObjects: lookup fields shown as related-record cards (kept from edits made in the org).
function layout(name, sections, actions, relatedLists, opts) {
  opts = opts || {};
  let x = `${H}<Layout ${NS}>\n`;
  for (const [label, items] of sections) {
    const half = Math.ceil(items.length / 2);
    const cols = [items.slice(0, half), items.slice(half)];
    x += `    <layoutSections>\n        <customLabel>true</customLabel>\n        <detailHeading>true</detailHeading>\n        <editHeading>true</editHeading>\n        <label>${esc(label)}</label>\n`;
    for (const col of cols) {
      x += '        <layoutColumns>\n';
      for (const [f, b] of col) x += `            <layoutItems>\n                <behavior>${b}</behavior>\n                <field>${f}</field>\n            </layoutItems>\n`;
      x += '        </layoutColumns>\n';
    }
    x += '        <style>TwoColumnsTopToBottom</style>\n    </layoutSections>\n';
  }
  if (actions && actions.length) {
    x += '    <platformActionList>\n        <actionListContext>Record</actionListContext>\n';
    // Visit layouts get no standard Edit: their action list is what phones show (mobile dynamic actions are off for standard objects).
    // Order layouts list their actions explicitly (Edit only), so nothing is appended for them either.
    [...actions, ...(/^(Visit|Order)-/.test(name) || actions.some(([n]) => n === 'Edit') ? [] : [['Edit', 'StandardButton']])].forEach(([a, t], i) => {
      x += `        <platformActionListItems>\n            <actionName>${a}</actionName>\n            <actionType>${t || 'QuickAction'}</actionType>\n            <sortOrder>${i}</sortOrder>\n        </platformActionListItems>\n`;
    });
    x += '    </platformActionList>\n';
  }
  // A related list is a name, or { name, fields (columns), excludeButtons }.
  for (const r of (relatedLists || [])) {
    const o = typeof r === 'string' ? { name: r } : r;
    x += `    <relatedLists>
${(o.excludeButtons || []).map(b => `        <excludeButtons>${b}</excludeButtons>\n`).join('')}${(o.fields || []).map(f => `        <fields>${f}</fields>\n`).join('')}        <relatedList>${o.name}</relatedList>
    </relatedLists>
`;
  }
  for (const f of (opts.relatedObjects || [])) x += `    <relatedObjects>${f}</relatedObjects>\n`;
  x += '    <showEmailCheckbox>false</showEmailCheckbox>\n    <showHighlightsPanel>false</showHighlightsPanel>\n    <showInteractionLogPanel>false</showInteractionLogPanel>\n    <showRunAssignmentRulesCheckbox>false</showRunAssignmentRulesCheckbox>\n    <showSubmitAndAttachButton>false</showSubmitAndAttachButton>\n</Layout>\n';
  w(`layouts/${name}.layout-meta.xml`, x);
}
const E = 'Edit', R = 'Readonly', Q = 'Required';
// Visit layouts deliberately omit standard Status (we use demo_p_ESS_Status__c / demo_p_Audit_Status__c) and the code-only fields
// demo_p_Approval_Lines_Pending__c, demo_p_Approver__c, demo_p_Started_Offline__c, demo_p_Submitted_Offline__c (FLS stays; Apex/LWC use them).
// PlannedVisitStartTime (set by our code) can't leave the Visit layouts: the deploy rejects it ("Layout must contain an item for
// required layout field: PlannedVisitStartTime", dry run 2026-12-13). It is kept off our highlights panels, the phone viewer and the
// desktop record details (Dynamic Forms sections on the Visit pages, see VISIT_BASE); phones still show it through the layout.
const ESS_SECTIONS = [
  ['ESS', [['AccountId', E], ['demo_p_Visit_Date__c', Q], ['PlaceId', Q], ['PlannedVisitStartTime', Q], ['demo_p_ESS_Status__c', R], ['demo_p_Order__c', R], ['OwnerId', R],
    ['demo_p_Submitted_On__c', R]]],
  // Patient Details stays off the page (FLS kept; entered on the New ESS form only)
  ['Form Details', [['demo_p_Form_Type__c', E], ['demo_p_Notes__c', E]]],
  // set by the ESS Submit tab (optional signature); the image (demo_p_Signature__c) stays off the layout, it is in the PDF
  ['Authorization Signature', [['demo_p_Signed_By__c', R], ['demo_p_Signer_Title__c', R], ['demo_p_Signed_On__c', R]]],
  ['Sent to SAP', [['demo_p_SAP_Log__c', R]]],
];
// Reps don't see the 'Sent to SAP' section (office layout keeps it).
// Files (RelatedFileList) must be on the layout: the record page's Files card (force:relatedListSingleContainer,
// AttachedContentDocuments) renders only for related lists on the user's layout. Phones' related-list container shows it too.
const VISIT_RELATED = ['RelatedFileList'];
layout('Visit-demo_p ESS Layout', ESS_SECTIONS.filter(s => s[0] !== 'Sent to SAP'), [['Visit.demo_p_Open_ESS']], VISIT_RELATED);
layout('Visit-demo_p ESS Office Layout', ESS_SECTIONS, [['Visit.demo_p_Back_Office_Action'], ['Visit.demo_p_Open_ESS']], VISIT_RELATED);
const PR_SECTIONS = [['Replenishment', [['ProductRequestNumber', R], ['Status', R], ['DestinationLocationId', R], ['demo_p_Visit__c', R], ['NeedByDate', E], ['OwnerId', R]]]];
layout('ProductRequest-demo_p Replenishment Layout', PR_SECTIONS, [], ['ProductRequestLineItem']);
layout('ProductRequest-demo_p Replenishment Office Layout', PR_SECTIONS, [['ProductRequest.demo_p_Replenishment_Action']], ['ProductRequestLineItem']);
const AUDIT_SECTIONS = [
  ['Audit', [['PlaceId', Q], ['AccountId', E], ['PlannedVisitStartTime', Q], ['demo_p_Audit_Type__c', E], ['demo_p_Audit_Status__c', R], ['demo_p_Due_Date__c', E],
    ['OwnerId', R], ['demo_p_First_Scan_On__c', R], ['demo_p_Submitted_On__c', R]]],
];
layout('Visit-demo_p Audit Layout', AUDIT_SECTIONS, [['Visit.demo_p_Open_Audit']], VISIT_RELATED);
layout('Account-demo_p Hospital Layout', [['Hospital', [['Name', Q], ['demo_p_Hospital_Code__c', E], ['OwnerId', R], ['ParentId', E], ['Phone', E]]]], [['Edit', 'StandardButton']]);  // no New ESS action: reps use the New Form tab (an empty list would leave the org's old actions in place)
const LOC_SECTIONS = [['Location', [['Name', Q], ['LocationType', Q], ['demo_p_Rep__c', E], ['demo_p_Account__c', E], ['IsInventoryLocation', E], ['demo_p_Is_Demo__c', R], ['ParentLocationId', E], ['OwnerId', R]]]];
layout('Location-demo_p Location Layout', LOC_SECTIONS);
// Create Audit is NOT on the layout any more: it is a dynamic action on demo_p_Location_Page (FIM app only), so it never shows on
// other apps' Location pages. Edit stays explicit (an empty list would leave the org's old actions in place). Phones read actions
// from this list (mobile dynamic actions are off for standard objects), so Create Audit is desktop-only.
// relatedObjects ParentLocationId was added in the org; kept so a deploy does not drop it.
layout('Location-demo_p Location Office Layout', LOC_SECTIONS, [['Edit', 'StandardButton']], null, { relatedObjects: ['ParentLocationId'] });
layout('demo_p_Non_Serialized_Product__c-demo_p Stock Layout', [['Stock', [['Name', R], ['demo_p_Product__c', E], ['demo_p_Location__c', E], ['demo_p_Lot_Number__c', E], ['demo_p_Serial_Number__c', E],
  ['demo_p_Expiration_Date__c', E], ['demo_p_Quantity__c', E], ['demo_p_Expiry_Band__c', R], ['demo_p_Product_Item__c', R], ['OwnerId', R]]]]);
layout('demo_p_Scan_Line__c-demo_p Audit Line Layout', [['Audit Line', [['Name', R], ['demo_p_Visit__c', E], ['demo_p_Row_Type__c', E], ['demo_p_Product__c', E], ['demo_p_Lot_Number__c', E],
  ['demo_p_Serial_Number__c', E], ['demo_p_Expiration_Date__c', E], ['demo_p_Quantity__c', E], ['demo_p_Scanned__c', R], ['demo_p_Expected__c', R], ['demo_p_Accounted__c', R],
  ['demo_p_Recon__c', E], ['demo_p_Diff__c', R]]]]);
layout('demo_p_ESS_Co_Owner__c-demo_p Co-Owner Layout', [['ESS Co-Owner', [['Name', R], ['demo_p_Visit__c', E], ['demo_p_User__c', E], ['OwnerId', R]]]]);
// ESS Order: header fields only (no created/modified timestamps); lines are the OrderItems list. Code owns the Visit link
// (AccountId / Status / EffectiveDate must be Required: the platform rejects Readonly for them).
// Edit only, and no Add / Edit Products: reps add lines in the ESS screen (c:demo_p_essHub).
const ORDER_ITEM_COLUMNS = ['Product2', 'demo_p_Lot_Number__c', 'demo_p_Serial_Number__c', 'Quantity', 'demo_p_Reason__c', 'demo_p_Approval_Status__c', 'demo_p_Stock_Owner__c'];
layout('Order-demo_p ESS Order Layout', [['ESS Order', [['OrderNumber', R], ['AccountId', Q], ['demo_p_Visit__c', R], ['Status', Q], ['OwnerId', R], ['TotalAmount', R],
  ['EffectiveDate', Q]]]], [['Edit', 'StandardButton']], [{ name: 'RelatedOrderItemList', fields: ORDER_ITEM_COLUMNS, excludeButtons: ['AddProduct', 'EditAllProduct'] }]);

// ---------- record pages ----------
// Visibility spec (components and highlights actions): falsy = always; a token; or [booleanFilter, ...tokens]. Tokens:
// 'mobile' / 'desktop' ({!$Client.FormFactor} = Small / Large; 'Medium' is rejected on these pages), 'cperm:X' / '!cperm:X' (custom permission X held / not held),
// 'Field=Value' ({!Record.Field} = Value).
function visRule(v, ind) {
  if (!v) return '';
  const [filter, ...toks] = Array.isArray(v) ? v : [null, v];
  const crit = t => t === 'mobile' ? ['{!$Client.FormFactor}', 'Small'] : t === 'desktop' ? ['{!$Client.FormFactor}', 'Large']
    : /^!?cperm:/.test(t) ? [`{!$Permission.CustomPermission.${t.replace(/^!?cperm:/, '')}}`, t[0] === '!' ? 'false' : 'true']
    : [`{!Record.${t.slice(0, t.indexOf('='))}}`, t.slice(t.indexOf('=') + 1)];
  const p = ' '.repeat(ind);
  return `\n${p}<visibilityRule>${filter ? `\n${p}    <booleanFilter>${filter}</booleanFilter>` : ''}${toks.map(t => {
    const [l, r] = crit(t);
    return `\n${p}    <criteria>\n${p}        <leftValue>${esc(l)}</leftValue>\n${p}        <operator>EQUAL</operator>\n${p}        <rightValue>${esc(r)}</rightValue>\n${p}    </criteria>`;
  }).join('')}\n${p}</visibilityRule>`;
}
// extra.main / extra.sidebar: components placed before the region's standard component; each is a name or { name, props: [[k, v]], vis, id }
// (id: identifier, needed when a component appears twice on the page).
// extra.base: { region: component } replaces that region's standard component (e.g. to give it a visibility rule).
function recordPage(api, label, sobject, extra) {
  extra = extra || {};
  const item = c => {
    const o = typeof c === 'string' ? { name: c } : c;
    return `        <itemInstances>
            <componentInstance>
${(o.props || []).map(([k, v]) => `                <componentInstanceProperties>
                    <name>${k}</name>
                    <value>${esc(v)}</value>
                </componentInstanceProperties>
`).join('')}                <componentName>${o.name}</componentName>
                <identifier>${o.id || o.name.replace(':', '_')}</identifier>${visRule(o.vis, 16)}
            </componentInstance>
        </itemInstances>
`;
  };
  // singleCol: one full-width column; the sidebar item (if any) goes under the main region
  const single = !!extra.singleCol;
  const region = (name, comp) => `    <flexiPageRegions>
${[...(extra[name] || []), (extra.base || {})[name] || comp, ...(single && name === 'main' && (extra.base || {}).sidebar ? [extra.base.sidebar] : [])].map(item).join('')}        <name>${name}</name>
        <type>Region</type>
    </flexiPageRegions>
`;
  w(`flexipages/${api}.flexipage-meta.xml`, `${H}<FlexiPage ${NS}>
${extra.highlights ? dynamicHighlights(extra.highlights) : region('header', 'force:highlightsPanel')}${extra.facets || ''}${region('main', 'force:detailPanel')}${single ? '' : region('sidebar', 'force:relatedListContainer')}    <masterLabel>${esc(label)}</masterLabel>
    <sobjectType>${sobject}</sobjectType>
    <template>
        <name>${single ? 'flexipage:recordHomeSingleColTemplateDesktop' : 'flexipage:recordHomeTemplateDesktop'}</name>
    </template>
    <type>RecordPage</type>
</FlexiPage>
`);
}
// Dynamic Forms field sections (used on the Visit pages, desktop only). sections = [[label, [[field, layout behavior], ...], vis?], ...];
// same two-column split as layout(); a one-field section gets one column. Returns { comps (for extra.main), facets (extra.facets) }.
function fieldSections(prefix, sections, baseVis) {
  let facets = '';
  const comps = [];
  const ui = b => (b === Q ? 'required' : b === R ? 'readonly' : 'none');
  sections.forEach(([label, items, vis], si) => {
    const half = Math.ceil(items.length / 2);
    const cols = items.length > 1 ? [items.slice(0, half), items.slice(half)] : [items];
    const colIds = cols.map((_, ci) => `Facet-${prefix}_s${si}_c${ci}`);
    cols.forEach((col, ci) => {
      facets += `    <flexiPageRegions>
${col.map(([f, b]) => `        <itemInstances>
            <fieldInstance>
                <fieldInstanceProperties>
                    <name>uiBehavior</name>
                    <value>${ui(b)}</value>
                </fieldInstanceProperties>
                <fieldItem>Record.${f}</fieldItem>
                <identifier>${prefix}_${f.replace(/_/g, '')}</identifier>
            </fieldInstance>
        </itemInstances>
`).join('')}        <name>${colIds[ci]}</name>
        <type>Facet</type>
    </flexiPageRegions>
`;
    });
    facets += `    <flexiPageRegions>
${colIds.map((fid, ci) => `        <itemInstances>
            <componentInstance>
                <componentInstanceProperties>
                    <name>body</name>
                    <value>${fid}</value>
                </componentInstanceProperties>
                <componentName>flexipage:column</componentName>
                <identifier>${prefix}_s${si}_col${ci}</identifier>
            </componentInstance>
        </itemInstances>
`).join('')}        <name>Facet-${prefix}_s${si}_cols</name>
        <type>Facet</type>
    </flexiPageRegions>
`;
    comps.push({ name: 'flexipage:fieldSection', id: `${prefix}_section${si}`, vis: vis || baseVis,
      props: [['columns', `Facet-${prefix}_s${si}_cols`], ['horizontalAlignment', 'false'], ['label', label]] });
  });
  return { comps, facets };
}
// Dynamic Highlights Panel header (Visit has no compact layouts in this org, so this is how we pick the header fields).
// h.primary: primary field (default Name). h.fields: secondary fields in display order. h.actions: [actionName, visibility spec (see visRule)].
// Actions listed here replace the layout's action list on desktop. On phones Visit (a standard object) takes its action bar
// from the layout's platformActionList unless the org setting "Dynamic Actions on Mobile for standard objects"
// (ActionsSettings.enableDynamicActionsMobileStdObj, off in this org) is on, so the action rules below only govern desktop today.
// (enableActionsInNative is a force:highlightsPanel property; record_flexipage:dynamicHighlights rejects it.)
function dynamicHighlights(h) {
  const fi = f => `        <itemInstances>
            <fieldInstance>
                <fieldInstanceProperties>
                    <name>uiBehavior</name>
                    <value>readonly</value>
                </fieldInstanceProperties>
                <fieldItem>Record.${f}</fieldItem>
                <identifier>Record${f.replace(/_/g, '')}Field</identifier>
            </fieldInstance>
        </itemInstances>
`;
  const facet = (name, flds) => `    <flexiPageRegions>
${flds.map(fi).join('')}        <name>${name}</name>
        <type>Facet</type>
    </flexiPageRegions>
`;
  return `    <flexiPageRegions>
        <itemInstances>
            <componentInstance>
                <componentInstanceProperties>
                    <name>actionNames</name>
                    <valueList>
${h.actions.map(([a, v]) => `                        <valueListItems>
                            <value>${a}</value>${visRule(v, 28)}
                        </valueListItems>
`).join('')}                    </valueList>
                </componentInstanceProperties>
                <componentInstanceProperties>
                    <name>primaryField</name>
                    <value>Facet-demo_p_primary</value>
                </componentInstanceProperties>
                <componentInstanceProperties>
                    <name>secondaryFields</name>
                    <value>Facet-demo_p_secondary</value>
                </componentInstanceProperties>
                <componentName>record_flexipage:dynamicHighlights</componentName>
                <identifier>record_flexipage_dynamicHighlights</identifier>
            </componentInstance>
        </itemInstances>
        <name>header</name>
        <type>Region</type>
    </flexiPageRegions>
${facet('Facet-demo_p_primary', [h.primary || 'Name'])}${facet('Facet-demo_p_secondary', h.fields)}`;
}
// Hospital page (NOT ASSIGNED any more: accounts use demo_p_Account_Page, see the app section; kept in source only).
// Desktop and phone; phones stack the sidebar below main. Header: dynamic highlights (Edit only, as the layout).
// Main: summary tiles (c:demo_p_hospitalSummary) + tabs Consignment Stock (c:demo_p_hospitalInventory in record mode) / Visits / Details.
// Sidebar: Account Team, Contacts, Activity, Files. Every instance gets its own identifier (recordPage() can't do facets or repeats).
function hospitalPage() {
  const comp = (name, id, props) => `        <itemInstances>
            <componentInstance>
${(props || []).map(([k, v]) => `                <componentInstanceProperties>
                    <name>${k}</name>
                    <value>${esc(v)}</value>
                </componentInstanceProperties>
`).join('')}                <componentName>${name}</componentName>
                <identifier>${id}</identifier>
            </componentInstance>
        </itemInstances>
`;
  const reg = (name, type, items) => `    <flexiPageRegions>
${items.join('')}        <name>${name}</name>
        <type>${type}</type>
    </flexiPageRegions>
`;
  const rl = (id, api, rows) => comp('force:relatedListSingleContainer', id, [['parentFieldApiName', 'Account.Id'], ['relatedListApiName', api],
    ['relatedListComponentOverride', 'NONE'], ['rowsToDisplay', String(rows)], ['showActionBar', 'true']]);
  const tabs = [
    ['demo_p_stockTab', 'Consignment Stock', 'Facet-demo_p_stock', comp('c:demo_p_hospitalInventory', 'c_demo_p_hospitalInventory')],
    ['demo_p_visitsTab', 'Visits', 'Facet-demo_p_visits', rl('demo_p_visitsList', 'Visits', 10)],
    ['demo_p_detailTab', 'Standard.Tab.detail', 'Facet-demo_p_detail', comp('force:detailPanel', 'force_detailPanel')],
  ];
  w('flexipages/demo_p_Hospital_Page.flexipage-meta.xml', `${H}<FlexiPage ${NS}>
${dynamicHighlights({ fields: ['demo_p_Hospital_Code__c', 'OwnerId', 'Phone', 'ParentId'], actions: [['Edit']] })}${tabs.map(([, , facet, body]) => reg(facet, 'Facet', [body])).join('')}${reg('Facet-demo_p_tabs', 'Facet', tabs.map(([id, title, facet], i) => comp('flexipage:tab', id, [['active', String(i === 0)], ['body', facet], ['title', title]])))}${reg('main', 'Region', [comp('c:demo_p_hospitalSummary', 'c_demo_p_hospitalSummary'), comp('flexipage:tabset', 'flexipage_tabset', [['tabs', 'Facet-demo_p_tabs']])])}${reg('sidebar', 'Region', [rl('demo_p_teamList', 'AccountTeamMembers', 10), rl('demo_p_contactsList', 'Contacts', 5),
    comp('runtime_sales_activities:activityPanel', 'runtime_sales_activities_activityPanel', [['showLegacyActivityComposer', 'false']]), rl('demo_p_filesList', 'AttachedContentDocuments', 5)])}    <masterLabel>FIM Hospital</masterLabel>
    <sobjectType>Account</sobjectType>
    <template>
        <name>flexipage:recordHomeTemplateDesktop</name>
    </template>
    <type>RecordPage</type>
</FlexiPage>
`);
}
hospitalPage();
// Location page (app default in the FIM app only, desktop + phone; see the app section).
// Header: standard highlights panel (compact layout) with dynamic actions: Create Audit for Recon Admin only, and Edit.
// On phones Location takes its actions from the layout (mobile dynamic actions are off for standard objects), where Create Audit
// no longer is, so Create Audit is a desktop action.
// Main: Inventory = standard Dynamic Related List on the stock rows (demo_p_Non_Serialized_Product__c.demo_p_Location__c; that is
// where lots/serials, quantity and expiry live; ProductItem only holds per-product totals and SerializedProduct is unused), then
// Audits = c:demo_p_locationAudits (audit Visits whose PlaceId is this Location). Visit has no standard related list on Location
// (UI API: Places / VisitLocation "not currently supported"), so Audits can't be a standard related list.
// Sidebar: record details.
function locationPage() {
  const prop = (k, v) => `                <componentInstanceProperties>
                    <name>${k}</name>
${v === undefined ? '' : Array.isArray(v) ? `                    <valueList>
${v.map(([val, vis]) => `                        <valueListItems>
                            <value>${esc(val)}</value>${visRule(vis, 28)}
                        </valueListItems>
`).join('')}                    </valueList>
` : `                    <value>${esc(v)}</value>
`}                </componentInstanceProperties>
`;
  const comp = (name, id, props) => `        <itemInstances>
            <componentInstance>
${(props || []).map(([k, v]) => prop(k, v)).join('')}                <componentName>${name}</componentName>
                <identifier>${id}</identifier>
            </componentInstance>
        </itemInstances>
`;
  const reg = (name, items) => `    <flexiPageRegions>
${items.join('')}        <name>${name}</name>
        <type>Region</type>
    </flexiPageRegions>
`;
  // Product Code = formula field demo_p_Product_Code__c (a spanning column demo_p_Product__r.ProductCode is rejected: 'Could not find
  // column', dry run 0Afak00000wZ7TRCA0). Used-up rows are hidden (Quantity > 0, as demo_p_InventoryController). adminFilters items are
  // 'Field|OPERATOR|value' (EQUALS, NOT_EQUAL, GREATER_THAN, GREATER_OR_EQUAL, LESS_THAN, ...).
  const STOCK_COLUMNS = ['demo_p_Product__c', 'demo_p_Product_Code__c', 'demo_p_Lot_Number__c', 'demo_p_Serial_Number__c', 'demo_p_Quantity__c', 'demo_p_Expiration_Date__c', 'demo_p_Expiry_Band__c'];
  w('flexipages/demo_p_Location_Page.flexipage-meta.xml', `${H}<FlexiPage ${NS}>
${reg('header', [comp('force:highlightsPanel', 'force_highlightsPanel', [
    ['actionNames', [['Location.demo_p_Create_Audit', 'cperm:demo_p_Recon_Admin'], ['Edit']]],
    ['collapsed', 'false'], ['enableActionsConfiguration', 'true'], ['enableActionsInNative', 'false'], ['hideChatterActions', 'false'], ['numVisibleActions', '3']])])}${reg('main', [
    comp('lst:dynamicRelatedList', 'demo_p_stockList', [['actionNames'], ['adminFilters', [['demo_p_Quantity__c|GREATER_THAN|0']]], ['maxRecordsToDisplay', '30'], ['parentFieldApiName', 'Location.Id'],
      ['relatedListApiName', 'demo_p_Stock_Rows__r'], ['relatedListDisplayType', 'ADVGRID'], ['relatedListFieldAliases', STOCK_COLUMNS.map(c => [c])],
      ['relatedListLabel', 'Inventory'], ['showActionBar', 'false'], ['sortFieldAlias', 'demo_p_Expiration_Date__c'], ['sortFieldOrder', 'Ascending']]),
    comp('c:demo_p_locationAudits', 'c_demo_p_locationAudits')])}${reg('sidebar', [comp('force:detailPanel', 'force_detailPanel')])}    <masterLabel>FIM Location</masterLabel>
    <sobjectType>Location</sobjectType>
    <template>
        <name>flexipage:recordHomeTemplateDesktop</name>
    </template>
    <type>RecordPage</type>
</FlexiPage>
`);
}
locationPage();
// Visit sidebar: desktop gets Activity + Files; phones keep the standard related lists.
const VISIT_DESKTOP_SIDEBAR = [
  { name: 'runtime_sales_activities:activityPanel', props: [['showLegacyActivityComposer', 'false']], vis: 'desktop' },
  { name: 'force:relatedListSingleContainer', vis: 'desktop', props: [['parentFieldApiName', 'Visit.Id'], ['relatedListApiName', 'AttachedContentDocuments'],
    ['relatedListComponentOverride', 'NONE'], ['rowsToDisplay', '10'], ['showActionBar', 'true']] },
];
// Record details: DESKTOP = Dynamic Forms field sections (the layout's sections minus PlannedVisitStartTime, which the platform keeps
// on the layouts as a required field); PHONES = the layout-driven detail panel as before (it still shows Planned Start Time).
const VISIT_BASE = { sidebar: { name: 'force:relatedListContainer', vis: 'mobile' }, main: { name: 'force:detailPanel', vis: 'mobile' } };
const noPlanned = secs => secs.map(([label, items]) => [label, items.filter(([f]) => f !== 'PlannedVisitStartTime')]);
const SAP_VIS = ['1 OR 2 OR 3', '!cperm:demo_p_Field_Rep', 'cperm:demo_p_Back_Office', 'cperm:demo_p_Approver'];
const ESS_FORM = fieldSections('essdf', noPlanned(ESS_SECTIONS), 'desktop');
const AUDIT_FORM = fieldSections('auddf', noPlanned(AUDIT_SECTIONS), 'desktop');
// The ESS screen (c:demo_p_essHub) opens on phones from (a) the Open ESS quick action on the layout (phones read actions from the
// layout's platformActionList since mobile dynamic actions are off; the mobile app runs LWCs OFFLINE only as quick actions, Mobile
// Offline Developer Guide) and (b) online, the 'Open ESS' button at the top of the page (c:demo_p_openFormButton, which shows the hub
// inline), with the rule below: phone-only + open status (demo_p_EssService.OPEN = New, Incomplete). Open ESS is not in the
// highlights panel (its dynamic actions never show on phones). Owner-only is enforced in the LWCs (the button hides for others)
// (a record-page rule can't compare {!Record.OwnerId} with {!$User.Id}: deploy rejects EQUAL on reference / id fields).
// Desktop users work from the SAP / approval panels; office users also get Back Office. Co-owners panel: phones only.
// The SAP panel is hidden from reps: it shows to users without demo_p_Field_Rep, or with Back Office / Approver
// (the admin holds every demo_p permission).
const ESS_HUB_VIS = ['1 AND (2 OR 3)', 'mobile', 'demo_p_ESS_Status__c=New', 'demo_p_ESS_Status__c=Incomplete'];
recordPage('demo_p_Visit_ESS_Page', 'FIM ESS', 'Visit', {
  main: [{ name: 'c:demo_p_openFormButton', id: 'demo_p_openEssButton', props: [['formType', 'ESS']], vis: ESS_HUB_VIS }, 'c:demo_p_essApprovalDecision',
    ...ESS_FORM.comps],
  facets: ESS_FORM.facets,
  sidebar: [{ name: 'c:demo_p_essSapPanel', vis: SAP_VIS },
    { name: 'c:demo_p_essCoOwners', vis: 'mobile' }, ...VISIT_DESKTOP_SIDEBAR],
  base: VISIT_BASE,
  highlights: {
    fields: ['AccountId', 'demo_p_Visit_Date__c', 'demo_p_Order__c', 'VisitTypeId', 'demo_p_ESS_Status__c'],
    actions: [['Visit.demo_p_Back_Office_Action', 'cperm:demo_p_Back_Office']],
  },
});
// The audit screen (c:demo_p_auditHub) opens on phones as Open ESS above: the layout's Open Audit quick action (online and offline)
// and, online, the 'Open Audit' button at the top of the page; rule phone-only + open status (demo_p_AuditLock.OPEN = New,
// In Progress). No actions in the highlights panel. Owner-only is enforced in the LWCs. The tally card stays on the page.
const AUDIT_OPEN_VIS = ['1 AND (2 OR 3)', 'mobile', 'demo_p_Audit_Status__c=New', 'demo_p_Audit_Status__c=In Progress'];
recordPage('demo_p_Visit_Audit_Page', 'FIM Audit', 'Visit', {
  main: [{ name: 'c:demo_p_openFormButton', id: 'demo_p_openAuditButton', props: [['formType', 'Audit']], vis: AUDIT_OPEN_VIS }, 'c:demo_p_auditTally',
    ...AUDIT_FORM.comps],
  facets: AUDIT_FORM.facets,
  sidebar: VISIT_DESKTOP_SIDEBAR,
  base: VISIT_BASE,
  // No ESS Order (demo_p_Order__c) on audits; no Planned Start Time in any Visit header (or in the desktop details, see VISIT_BASE).
  highlights: {
    fields: ['PlaceId', 'VisitTypeId', 'demo_p_Audit_Status__c'],
    actions: [],
  },
});
// ESS Order: header (Order Number; Order.Name has no FLS here), the ESS lines as an enhanced list (columns = the layout's
// RelatedOrderItemList fields; no action bar, so no Add / Edit Products), then details, then Files (desktop only).
// One full-width column (2026-12-13: the two-column page left the right side empty).
recordPage('demo_p_Order_ESS_Page', 'FIM ESS Order', 'Order', {
  singleCol: true,
  main: [{ name: 'force:relatedListSingleContainer', id: 'demo_p_orderItemsList', props: [['parentFieldApiName', 'Order.Id'], ['relatedListApiName', 'OrderItems'],
    ['relatedListComponentOverride', 'ADVGRID'], ['rowsToDisplay', '10'], ['showActionBar', 'false']] }],
  base: { sidebar: { name: 'force:relatedListSingleContainer', id: 'demo_p_orderFilesList', vis: 'desktop', props: [['parentFieldApiName', 'Order.Id'],
    ['relatedListApiName', 'AttachedContentDocuments'], ['relatedListComponentOverride', 'NONE'], ['rowsToDisplay', '5'], ['showActionBar', 'true']] } },
  highlights: { primary: 'OrderNumber', fields: ['AccountId', 'demo_p_Visit__c', 'Status', 'TotalAmount'], actions: [['Edit']] },
});

// ---------- quick actions (LWC) ----------
for (const [api, label, lwc] of [['Visit.demo_p_Open_ESS', 'Open ESS', 'demo_p_essHub'], ['Account.demo_p_New_ESS', 'New ESS', 'demo_p_essCreate'],
  ['Visit.demo_p_Back_Office_Action', 'Back Office', 'demo_p_essBackOffice'], ['ProductRequest.demo_p_Replenishment_Action', 'Ship / Receive', 'demo_p_replenishmentAction'],
  ['Visit.demo_p_Open_Audit', 'Open Audit', 'demo_p_auditHub'], ['Location.demo_p_Create_Audit', 'Create Audit', 'demo_p_auditCreate']]) {
  w(`quickActions/${api}.quickAction-meta.xml`, `${H}<QuickAction ${NS}>
    <label>${label}</label>
    <lightningWebComponent>${lwc}</lightningWebComponent>
    <optionsCreateFeedItem>false</optionsCreateFeedItem>
    <type>LightningWebComponent</type>
</QuickAction>
`);
}

// ---------- tabs ----------
w('tabs/demo_p_Non_Serialized_Product__c.tab-meta.xml', `${H}<CustomTab ${NS}>\n    <customObject>true</customObject>\n    <motif>Custom98: Box</motif>\n</CustomTab>\n`);
for (const [api, label, lwc, motif] of [['demo_p_Trunk_Inventory', 'My Inventory', 'demo_p_trunkInventory', 'Custom31: Truck'],
  ['demo_p_Hospital_Inventory', 'Hospital Inventory', 'demo_p_hospitalInventory', 'Custom7: Hospital'],
  ['demo_p_New_ESS', 'New ESS', 'demo_p_essCreate', 'Custom18: Form'],
  // My Delivery (10_My_Delivery.md): the rep's replenishment shipments. Reps (TM / ATM / CS permission sets) and the admin (Admin_Setup).
  ['demo_p_My_Delivery', 'My Delivery', 'demo_p_myDelivery', 'Custom98: Box']]) {
  w(`tabs/${api}.tab-meta.xml`, `${H}<CustomTab ${NS}>\n    <label>${label}</label>\n    <lwcComponent>${lwc}</lwcComponent>\n    <motif>${motif}</motif>\n</CustomTab>\n`);
}

// ---------- app ----------
// 'Admin' = System Administrator: same pages inside this app only (overrides are per app, so other demos' apps are untouched)
const PROFILES = ['demo_p Field User', 'demo_p Office User', 'Admin'];
// Accounts: our hospitals and the ~50 shared SDO accounts (shared_accounts.csv, all SDO_Account_Simple) use demo_p_Account_Page,
// a static copy of the org default SDO_Account_Default without the Field Service, Commerce and Maps tabs
// (flexipages/demo_p_Account_Page.flexipage-meta.xml, not generated). demo_p_Hospital_Page is still generated but no longer assigned.
const ACCOUNT_PAGE_RTS = ['Account.demo_p_Hospital', 'Account.SDO_Account_Simple'];
let overrides = '';
for (const p of PROFILES) {
  for (const [page, obj, rtName, ff] of [...ACCOUNT_PAGE_RTS.flatMap(rt => [['demo_p_Account_Page', 'Account', rt, 'Large'], ['demo_p_Account_Page', 'Account', rt, 'Small']]),
      ['demo_p_Visit_ESS_Page', 'Visit', 'Visit.demo_p_ESS', 'Large'], ['demo_p_Visit_ESS_Page', 'Visit', 'Visit.demo_p_ESS', 'Small'],
      ['demo_p_Visit_Audit_Page', 'Visit', 'Visit.demo_p_Audit', 'Large'], ['demo_p_Visit_Audit_Page', 'Visit', 'Visit.demo_p_Audit', 'Small'],
      ['demo_p_Order_ESS_Page', 'Order', 'Order.demo_p_ESS', 'Large'], ['demo_p_Order_ESS_Page', 'Order', 'Order.demo_p_ESS', 'Small']]) {
    overrides += `    <profileActionOverrides>
        <actionName>View</actionName>
        <content>${page}</content>
        <formFactor>${ff}</formFactor>
        <pageOrSobjectType>${obj}</pageOrSobjectType>
${rtName ? `        <recordType>${rtName}</recordType>\n` : ''}        <type>Flexipage</type>
        <profile>${p}</profile>
    </profileActionOverrides>
`;
  }
}
// Location: demo_p_Location_Page is the APP DEFAULT (desktop + phone) of this app only: every profile using the app gets it, no other
// app or the org default is affected. (Until 2026-12-13 it was assigned per profile, desktop only.)
// Note: leaving a profileActionOverride out of this file does NOT delete it in the org. To delete one, deploy a freshly retrieved app
// file in which that entry has no <content> and <type>Default</type> (done for the 3 old Location entries, deploy 0Afak00000wZ2vBCAS).
const APP_DEFAULTS = [['demo_p_Location_Page', 'Location', 'Large'], ['demo_p_Location_Page', 'Location', 'Small']];
const appDefaults = APP_DEFAULTS.map(([page, obj, ff]) => `    <actionOverrides>
        <actionName>View</actionName>
        <content>${page}</content>
        <formFactor>${ff}</formFactor>
        <skipRecordTypeSelect>false</skipRecordTypeSelect>
        <type>Flexipage</type>
        <pageOrSobjectType>${obj}</pageOrSobjectType>
    </actionOverrides>
`).join('');
// Locations tab: in the nav for everyone, but hidden on the demo_p Field User profile, so only Back Office and admins see it.
// My Delivery after New ESS (tab access: rep permission sets + demo_p_Admin_Setup; AD and Back Office get no tab setting for it).
const APP_TABS = ['standard-Account', 'standard-Contact', 'standard-Visit', 'standard-Location', 'demo_p_Trunk_Inventory', 'demo_p_Hospital_Inventory', 'demo_p_New_ESS',
  'demo_p_My_Delivery'];
w('applications/demo_p_Field_Inventory.app-meta.xml', `${H}<CustomApplication ${NS}>
${appDefaults}    <brand>
        <headerColor>#0B5CAB</headerColor>
        <shouldOverrideOrgTheme>false</shouldOverrideOrgTheme>
    </brand>
    <description>${DESC}</description>
    <formFactors>Small</formFactors>
    <formFactors>Large</formFactors>
    <isNavAutoTempTabsDisabled>false</isNavAutoTempTabsDisabled>
    <isNavPersonalizationDisabled>false</isNavPersonalizationDisabled>
    <label>Field Inventory</label>
    <navType>Standard</navType>
${overrides}${APP_TABS.map(t => `    <tabs>${t}</tabs>\n`).join('')}    <uiType>Lightning</uiType>
</CustomApplication>
`);

// ---------- profiles ----------
function profile(name, office) {
  const rtv = (rt, def) => `    <recordTypeVisibilities>\n        <default>${def}</default>\n        <recordType>${rt}</recordType>\n        <visible>true</visible>\n    </recordTypeVisibilities>\n`;
  const la = (layoutName, rt) => `    <layoutAssignments>\n        <layout>${layoutName}</layout>\n${rt ? `        <recordType>${rt}</recordType>\n` : ''}    </layoutAssignments>\n`;
  w(`profiles/${name}.profile-meta.xml`, `${H}<Profile ${NS}>
    <applicationVisibilities>
        <application>demo_p_Field_Inventory</application>
        <default>true</default>
        <visible>true</visible>
    </applicationVisibilities>
    <custom>true</custom>
    <description>${DESC}${office ? ' (back office)' : ' (TM, ATM, CS, AD)'}</description>
${la('Account-demo_p Hospital Layout', 'Account.demo_p_Hospital')}${la('Account-Account Layout')}${la('Account-SDO - Account', 'Account.SDO_Account_Simple')}${la('Contact-SDO - Contact')}${la('Contact-SDO - Contact', 'Contact.SDO_Contact')}${la('Order-demo_p ESS Order Layout', 'Order.demo_p_ESS')}${la(office ? 'Location-demo_p Location Office Layout' : 'Location-demo_p Location Layout')}${la(office ? 'Visit-demo_p ESS Office Layout' : 'Visit-demo_p ESS Layout', 'Visit.demo_p_ESS')}${la(office ? 'ProductRequest-demo_p Replenishment Office Layout' : 'ProductRequest-demo_p Replenishment Layout', 'ProductRequest.demo_p_Replenishment')}${la('Visit-demo_p Audit Layout', 'Visit.demo_p_Audit')}${la('demo_p_Non_Serialized_Product__c-demo_p Stock Layout')}${la('demo_p_Scan_Line__c-demo_p Audit Line Layout')}${la('demo_p_ESS_Co_Owner__c-demo_p Co-Owner Layout')}${rtv('Account.demo_p_Hospital', true)}${rtv('Order.demo_p_ESS', true)}${rtv('Product2.demo_p_Device', true)}${rtv('ProductRequest.demo_p_Replenishment', true)}${rtv('ProductRequestLineItem.demo_p_Replenishment', true)}${rtv('Visit.demo_p_Audit', !!office)}${rtv('Visit.demo_p_ESS', !office)}${[['standard-Contact', 'DefaultOn'], ['standard-Location', office ? 'DefaultOn' : 'Hidden'], ['standard-Visit', 'DefaultOn']].map(([t, v]) => '    <tabVisibilities>\n        <tab>' + t + '</tab>\n        <visibility>' + v + '</visibility>\n    </tabVisibilities>\n').join('')}    <userLicense>Salesforce</userLicense>
    <userPermissions>
        <enabled>true</enabled>
        <name>LightningExperienceUser</name>
    </userPermissions>
</Profile>
`);
}
profile('demo_p Field User', false);
profile('demo_p Office User', true);

// ---------- System Administrator: additive only ----------
// A partial profile: a deploy changes just these elements (app visibility, our tabs, layouts for OUR record types).
// Nothing else on the shared Admin profile is touched.
{
  const la = (layoutName, rt) => `    <layoutAssignments>\n        <layout>${layoutName}</layout>\n        <recordType>${rt}</recordType>\n    </layoutAssignments>\n`;
  const tv = t => `    <tabVisibilities>\n        <tab>${t}</tab>\n        <visibility>DefaultOn</visibility>\n    </tabVisibilities>\n`;
  w('profiles/Admin.profile-meta.xml', `${H}<Profile ${NS}>
    <applicationVisibilities>
        <application>demo_p_Field_Inventory</application>
        <default>false</default>
        <visible>true</visible>
    </applicationVisibilities>
${la('Account-demo_p Hospital Layout', 'Account.demo_p_Hospital')}${la('Order-demo_p ESS Order Layout', 'Order.demo_p_ESS')}${la('ProductRequest-demo_p Replenishment Office Layout', 'ProductRequest.demo_p_Replenishment')}${la('Visit-demo_p Audit Layout', 'Visit.demo_p_Audit')}${la('Visit-demo_p ESS Office Layout', 'Visit.demo_p_ESS')}${['demo_p_Hospital_Inventory', 'demo_p_New_ESS', 'demo_p_Trunk_Inventory'].map(tv).join('')}    <tabVisibilities>
        <tab>demo_p_Non_Serialized_Product__c</tab>
        <visibility>Hidden</visibility>
    </tabVisibilities>
</Profile>
`);
}

// ---------- sharing rule: our hospitals (owned under demo_p_AD) -> Read for Back Office role ----------
w('sharingRules/Account.sharingRules-meta.xml', `${H}<SharingRules ${NS}>
    <sharingOwnerRules>
        <fullName>demo_p_Hospitals_to_Back_Office</fullName>
        <accessLevel>Read</accessLevel>
        <accountSettings>
            <caseAccessLevel>None</caseAccessLevel>
            <contactAccessLevel>None</contactAccessLevel>
            <opportunityAccessLevel>None</opportunityAccessLevel>
        </accountSettings>
        <description>${DESC}</description>
        <label>FIM hospitals to Back Office</label>
        <sharedTo>
            <role>demo_p_Back_Office</role>
        </sharedTo>
        <sharedFrom>
            <roleAndSubordinatesInternal>demo_p_AD</roleAndSubordinatesInternal>
        </sharedFrom>
    </sharingOwnerRules>
</SharingRules>
`);
console.log('stage2 generated; fields with FLS:', flsFields.length, 'rep-editable:', repEditable.length);

// ---------- admin/setup permission set (seed, scheduled job, tests run as the admin) ----------
{
  const rts = ['Account.demo_p_Hospital', 'Order.demo_p_ESS', 'Product2.demo_p_Device', 'ProductRequest.demo_p_Replenishment',
    'ProductRequestLineItem.demo_p_Replenishment', 'Visit.demo_p_Audit', 'Visit.demo_p_ESS'];
  const full = { c: 1, e: 1, d: 1 };
  let x = `${H}<PermissionSet ${NS}>\n    <description>${DESC}: record types and fields for the admin who runs setup, the scenario job and tests</description>\n`;
  for (const c of CLASSES) x += `    <classAccesses>\n        <apexClass>${c}</apexClass>\n        <enabled>true</enabled>\n    </classAccesses>\n`;
  for (const c of Object.keys(CPERMS)) x += `    <customPermissions>\n        <enabled>true</enabled>\n        <name>${c}</name>\n    </customPermissions>\n`;
  for (const f of flsFields) x += fieldPerm(fqn(f), !f.formula);
  x += '    <hasActivationRequired>false</hasActivationRequired>\n    <label>FIM Demo Admin</label>\n';
  const objs = { Contact: {}, Account: { c: 1, e: 1 }, Product2: { c: 1, e: 1 }, Location: { c: 1, e: 1 }, ProductItem: { c: 1, e: 1 },
    Visit: { c: 1, e: 1 }, Order: { c: 1, e: 1 }, ProductRequest: { c: 1, e: 1 }, ProductRequestLineItem: { c: 1, e: 1 },
    demo_p_Non_Serialized_Product__c: full, demo_p_Scan_Line__c: full, demo_p_ESS_Co_Owner__c: full };
  for (const [obj, p] of Object.entries(objs).sort()) x += objPerm(obj, p);
  for (const p of PAGES) x += pageAccess(p);
  for (const rt of rts) x += `    <recordTypeVisibilities>\n        <recordType>${rt}</recordType>\n        <visible>true</visible>\n    </recordTypeVisibilities>\n`;
  for (const t of CUSTOM_TABS) x += `    <tabSettings>\n        <tab>${t}</tab>\n        <visibility>Visible</visibility>\n    </tabSettings>\n`;
  x += '</PermissionSet>\n';
  w('permissionsets/demo_p_Admin_Setup.permissionset-meta.xml', x);
  console.log('admin setup permission set generated');
}

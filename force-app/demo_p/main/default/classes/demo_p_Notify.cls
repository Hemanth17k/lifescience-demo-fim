/**
 * demo_p lightweight FIM demo: bell notifications (type demo_p_Field_Inventory).
 * A failed bell never breaks the save that sent it.
 */
public without sharing class demo_p_Notify {
    static Id typeId;
    @TestVisible static Integer sent = 0;
    @TestVisible static List<String> titles = new List<String>();

    public static void bell(Set<Id> userIds, String title, String body, Id targetId) {
        try {
            Set<String> recipients = new Set<String>();
            if (userIds != null) {
                for (Id u : userIds) if (u != null) recipients.add(u);
            }
            if (recipients.isEmpty() || targetId == null) return;
            titles.add(title);
            if (typeId == null) {
                List<CustomNotificationType> t = [SELECT Id FROM CustomNotificationType WHERE DeveloperName = 'demo_p_Field_Inventory' LIMIT 1];
                if (t.isEmpty()) return;
                typeId = t[0].Id;
            }
            Messaging.CustomNotification n = new Messaging.CustomNotification();
            n.setNotificationTypeId(typeId);
            n.setTitle(title.left(250));
            n.setBody(String.isBlank(body) ? title.left(250) : body.left(750));
            n.setTargetId(targetId);
            n.send(recipients);
            sent++;
        } catch (Exception e) {
            System.debug(LoggingLevel.WARN, 'demo_p bell failed: ' + e.getMessage());
        }
    }
}

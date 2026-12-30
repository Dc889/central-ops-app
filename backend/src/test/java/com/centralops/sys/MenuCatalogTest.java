package com.centralops.sys;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.centralops.common.UserPrincipal;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

class MenuCatalogTest {
    @Test
    void adminSeesCmdbLedgerGuestDoesNot() {
        List<Map<String, Object>> adminMenus =
                MenuCatalog.menusFor(new UserPrincipal("s", "admin01", "p", "n", List.of("R1"), true, 0, 1));
        assertTrue(containsLabel(adminMenus, "CMDB 台账"));
        assertTrue(MenuCatalog.permsFor(new UserPrincipal("s", "admin01", "p", "n", List.of("R1"), true, 0, 1))
                .contains("cmdb:read"));

        List<Map<String, Object>> guestMenus =
                MenuCatalog.menusFor(new UserPrincipal("s", "guest01", "p", "n", List.of("R8"), false, 0, 1));
        assertFalse(containsLabel(guestMenus, "CMDB 台账"));
        assertFalse(MenuCatalog.permsFor(new UserPrincipal("s", "guest01", "p", "n", List.of("R8"), false, 0, 1))
                .contains("cmdb:read"));
    }

    private static boolean containsLabel(List<Map<String, Object>> menus, String label) {
        for (Map<String, Object> menu : menus) {
            if (label.equals(menu.get("label"))) {
                return true;
            }
            Object children = menu.get("children");
            if (children instanceof List<?> list) {
                @SuppressWarnings("unchecked")
                List<Map<String, Object>> childMenus = (List<Map<String, Object>>) list;
                if (containsLabel(childMenus, label)) {
                    return true;
                }
            }
        }
        return false;
    }
}

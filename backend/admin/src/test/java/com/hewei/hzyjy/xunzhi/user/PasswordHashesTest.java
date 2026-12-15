package com.hewei.hzyjy.xunzhi.user;
import com.hewei.hzyjy.xunzhi.user.service.PasswordHashes;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
class PasswordHashesTest {
    @Test void saltedHashesVerifyWithoutStoringPassword() {
        String first=PasswordHashes.hash("a-long-test-password"),second=PasswordHashes.hash("a-long-test-password");
        assertNotEquals(first,second);assertFalse(first.contains("a-long-test-password"));
        assertTrue(PasswordHashes.matches("a-long-test-password",first));assertFalse(PasswordHashes.matches("wrong",first));
    }
    @Test void legacyVerificationAndMalformedHashesAreBounded() {
        assertTrue(PasswordHashes.matches("legacy-value","legacy-value"));
        assertFalse(PasswordHashes.matches("x","pbkdf2-sha256$999999999$a$b"));
        assertFalse(PasswordHashes.matches("x","pbkdf2-sha256$600000$invalid$invalid"));
    }
}

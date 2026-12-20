package org.tektahta.nearby;

import static org.junit.Assert.*;
import org.junit.Test;
import java.nio.charset.StandardCharsets;

public class OneCodeTest {
    private static final String FRAME = "TT1E-S-YWJj_-.1234abcd";

    @Test public void roundTripPreservesAscii() {
        assertEquals(FRAME, OneCode.decode(OneCode.encode(FRAME)));
    }

    @Test public void acceptsEncryptedQuestions() {
        String questions = FRAME.replace("-S-", "-Q-");
        assertEquals(questions, OneCode.decode(OneCode.encode(questions)));
        assertThrows(IllegalArgumentException.class, () -> OneCode.encode(FRAME + questions));
    }

    @Test public void acceptsAtMostOneEncryptedMaterial() {
        for (String invalid : new String[]{ "", "TT1-S-YWJj.1234abcd", "TT1-Q-YWJj.1234abcd", "TT1E-X-YWJj.1234abcd",
                FRAME + "\n" + FRAME, FRAME + " ", "TT1E-S-ç.1234abcd" }) {
            assertThrows(IllegalArgumentException.class, () -> OneCode.encode(invalid));
            assertThrows(IllegalArgumentException.class, () -> OneCode.decode(invalid.getBytes(StandardCharsets.UTF_8)));
        }
        assertThrows(IllegalArgumentException.class, () -> OneCode.decode(null));
        assertThrows(IllegalArgumentException.class, () -> OneCode.encode(null));
    }

    @Test public void byteLimitIsInclusive() {
        String max = "TT1E-S-" + "A".repeat(32768 - 16) + ".1234abcd";
        assertEquals(32768, OneCode.encode(max).length);
        assertThrows(IllegalArgumentException.class, () -> OneCode.encode(max.replace("-S-", "-S-AA")));
        assertThrows(IllegalArgumentException.class, () -> OneCode.decode(new byte[32769]));
    }
}

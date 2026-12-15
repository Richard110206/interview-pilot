package com.hewei.hzyjy.xunzhi.interview.voice;

import com.hewei.hzyjy.xunzhi.common.convention.exception.ClientException;
import com.hewei.hzyjy.xunzhi.interview.application.InterviewSessionOwnershipService;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class InterviewVoiceTicketsTest {
    @Test void ticketIsSingleUseAndBoundToOwner() {
        var ownership = mock(InterviewSessionOwnershipService.class);
        var properties = mock(InterviewVoiceProperties.class);
        when(properties.available()).thenReturn(true);
        var tickets = new InterviewVoiceTickets(ownership, properties);
        String token = tickets.issue("interview-a", 1L);
        var claimed = tickets.consume(token);
        assertEquals("interview-a", claimed.sessionId()); assertEquals(1L, claimed.userId());
        assertNull(tickets.consume(token)); assertNull(tickets.consume("unknown")); assertNull(tickets.consume(null));
        verify(ownership, times(2)).requireOwnedSession("interview-a", 1L);
    }
    @Test void cannotIssueTicketForAnotherUsersInterview() {
        var ownership = mock(InterviewSessionOwnershipService.class);
        var properties = mock(InterviewVoiceProperties.class);
        doThrow(new ClientException("not owned")).when(ownership).requireOwnedSession("other", 1L);
        var tickets = new InterviewVoiceTickets(ownership, properties);
        assertThrows(ClientException.class, () -> tickets.issue("other", 1L));
        verifyNoInteractions(properties);
    }
    @Test void issuingANewTicketInvalidatesThePreviousTicket() {
        var ownership = mock(InterviewSessionOwnershipService.class);
        var properties = mock(InterviewVoiceProperties.class);
        when(properties.available()).thenReturn(true);
        var tickets = new InterviewVoiceTickets(ownership, properties);
        String old = tickets.issue("interview-a", 1L); String current = tickets.issue("interview-b", 1L);
        assertNull(tickets.consume(old)); assertEquals("interview-b", tickets.consume(current).sessionId());
    }
    @Test void disabledServiceDoesNotIssueTicket() {
        var ownership = mock(InterviewSessionOwnershipService.class);
        var tickets = new InterviewVoiceTickets(ownership, mock(InterviewVoiceProperties.class));
        assertThrows(ClientException.class, () -> tickets.issue("interview-a", 1L));
    }
}

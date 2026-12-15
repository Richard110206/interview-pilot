package com.hewei.hzyjy.xunzhi.interview.learning;

import com.alibaba.fastjson2.*;
import com.hewei.hzyjy.xunzhi.common.convention.exception.ClientException;
import com.hewei.hzyjy.xunzhi.interview.project.*;
import org.junit.jupiter.api.Test;
import java.util.List;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class InterviewReviewCoachTest {
    private JSONObject guide() {return JSON.parseObject("{\"reply\":\"先讲原子性\",\"outline\":[\"事务边界\"],\"referenceAnswer\":\"事务失败回滚\",\"spokenAnswer\":\"我会明确事务边界\",\"followUpQuestions\":[],\"sourceIds\":[\"code-1\"],\"diagram\":{\"title\":\"思路图\",\"nodes\":[{\"id\":\"a\",\"label\":\"事务\"}],\"edges\":[]}}");}
    private InterviewLearningStore.Source source() {var source=new InterviewLearningStore.Source();source.setId("code-1");source.setKind("code");return source;}
    @Test void rejectsInventedSourceAndDiagramNodes() {
        var invented=guide();invented.put("sourceIds",List.of("invented"));assertThrows(ClientException.class,()->InterviewReviewCoach.validate(invented,List.of(source())));
        var invalid=guide();invalid.getJSONObject("diagram").getJSONArray("edges").add(JSON.parseObject("{\"from\":\"a\",\"to\":\"missing\"}"));
        assertThrows(ClientException.class,()->InterviewReviewCoach.validate(invalid,List.of(source())));
    }
    @Test void requiresCodeEvidenceWhenCodeWasProvided() {
        var value=guide();value.put("sourceIds",List.of());assertThrows(ClientException.class,()->InterviewReviewCoach.validate(value,List.of(source())));
        assertDoesNotThrow(()->InterviewReviewCoach.validate(guide(),List.of(source())));
    }
    @Test void rejectsNonTextContentBeforeItCanBreakTheViewer() {
        var value=guide();value.put("spokenAnswer",new JSONObject());assertThrows(ClientException.class,()->InterviewReviewCoach.validate(value,List.of(source())));
    }
    @Test void checksOwnershipBeforeReadingOrImportingCode() {
        var learning=mock(InterviewLearningService.class);var projects=mock(InterviewProjectStore.class);var github=mock(GitHubRepositoryClient.class);
        when(learning.ownedItem("other",2L)).thenThrow(new ClientException("not owned"));
        var coach=new InterviewReviewCoach(learning,projects,github,mock(ReviewCoachModel.class),mock(org.springframework.data.mongodb.core.MongoTemplate.class));
        assertThrows(ClientException.class,()->coach.attach("other",2L,"https://github.com/example/repo",null,null));
        assertThrows(ClientException.class,()->coach.read("other",2L));verifyNoInteractions(projects,github);
        assertThrows(ClientException.class,()->coach.assessmentSources("other",2L));verifyNoInteractions(projects,github);
    }
}

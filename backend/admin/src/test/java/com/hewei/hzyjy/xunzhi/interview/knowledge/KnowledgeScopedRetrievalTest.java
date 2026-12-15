package com.hewei.hzyjy.xunzhi.interview.knowledge;
import com.hewei.hzyjy.xunzhi.interview.knowledge.dao.entity.*;
import com.hewei.hzyjy.xunzhi.interview.knowledge.dao.mapper.*;
import com.hewei.hzyjy.xunzhi.interview.knowledge.rag.*;
import dev.langchain4j.data.document.Metadata;
import dev.langchain4j.data.embedding.Embedding;
import dev.langchain4j.data.segment.TextSegment;
import dev.langchain4j.model.embedding.EmbeddingModel;
import dev.langchain4j.model.output.Response;
import dev.langchain4j.store.embedding.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.*;
class KnowledgeScopedRetrievalTest {
    @Test @SuppressWarnings("unchecked") void filtersVectorQueryAndRevalidatesAgainstCurrentSqlContent() {
        var props=new KnowledgeRagProperties();props.setEnabled(true);
        var documents=mock(KnowledgeDocumentMapper.class);var chunks=mock(KnowledgeChunkMapper.class);
        ObjectProvider<EmbeddingModel> models=mock(ObjectProvider.class);ObjectProvider<EmbeddingStore<TextSegment>> stores=mock(ObjectProvider.class);
        var model=mock(EmbeddingModel.class);EmbeddingStore<TextSegment> store=mock(EmbeddingStore.class);
        when(models.getIfAvailable()).thenReturn(model);when(models.getObject()).thenReturn(model);
        when(stores.getIfAvailable()).thenReturn(store);when(stores.getObject()).thenReturn(store);
        var doc=document(1L,null,"PUBLIC");when(documents.selectList(any())).thenReturn(List.of(doc));when(documents.selectById(1L)).thenReturn(doc);
        var embedding=Embedding.from(new float[]{1,0});when(model.embed(anyString())).thenReturn(Response.from(embedding));
        var allowed=TextSegment.from("stale vector content",Metadata.from(Map.of("chunkKey","10","documentId","1")));
        var forbidden=TextSegment.from("private secret",Metadata.from(Map.of("chunkKey","20","documentId","2")));
        when(store.search(any())).thenReturn(new EmbeddingSearchResult<>(List.of(new EmbeddingMatch<>(.9,"10",embedding,allowed),new EmbeddingMatch<>(.99,"20",embedding,forbidden))));
        var first=new KnowledgeChunkDO();first.setId(10L);first.setDocumentId(1L);first.setDelFlag(0);first.setHeading("原理");first.setContent("current SQL content");
        var second=new KnowledgeChunkDO();second.setId(20L);second.setDocumentId(2L);second.setDelFlag(0);second.setContent("private secret");
        when(chunks.selectById(10L)).thenReturn(first);when(chunks.selectById(20L)).thenReturn(second);
        var service=new KnowledgeRagService(props,documents,chunks,models,stores);
        var results=service.searchForUser("TCP",5,7L,null);
        assertEquals(1,results.size());assertEquals("current SQL content",results.get(0).content());
        var captor=org.mockito.ArgumentCaptor.forClass(EmbeddingSearchRequest.class);verify(store).search(captor.capture());
        assertNotNull(captor.getValue().filter());assertTrue(captor.getValue().filter().toString().contains("documentId"));
        verify(documents,never()).selectById(2L);
    }
    @Test @SuppressWarnings("unchecked") void textFallbackAlsoRejectsAnotherOwnersContent() {
        var props=new KnowledgeRagProperties();var docs=mock(KnowledgeDocumentMapper.class);var chunks=mock(KnowledgeChunkMapper.class);
        ObjectProvider<EmbeddingModel> models=mock(ObjectProvider.class);ObjectProvider<EmbeddingStore<TextSegment>> stores=mock(ObjectProvider.class);
        when(docs.selectList(any())).thenReturn(List.of(document(1L,7L,"PRIVATE")));
        var evil=new KnowledgeChunkDO();evil.setId(2L);evil.setDocumentId(2L);evil.setContent("TCP private");evil.setDelFlag(0);
        when(chunks.selectList(any())).thenReturn(List.of(evil));when(docs.selectById(2L)).thenReturn(document(2L,9L,"PRIVATE"));
        assertTrue(new KnowledgeRagService(props,docs,chunks,models,stores).searchForUser("TCP",5,7L,null).isEmpty());
        verifyNoInteractions(models,stores);
    }
    private KnowledgeDocumentDO document(Long id,Long owner,String visibility) {
        var doc=new KnowledgeDocumentDO();doc.setId(id);doc.setOwnerId(owner);doc.setVisibility(visibility);doc.setDelFlag(0);doc.setStatus(1);doc.setLibraryId(3L);return doc;
    }
}

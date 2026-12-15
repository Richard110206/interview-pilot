package com.hewei.hzyjy.xunzhi.interview.knowledge;

import com.baomidou.mybatisplus.core.conditions.Wrapper;
import com.hewei.hzyjy.xunzhi.common.convention.context.UserContext;
import com.hewei.hzyjy.xunzhi.common.convention.exception.ClientException;
import com.hewei.hzyjy.xunzhi.interview.knowledge.dao.entity.*;
import com.hewei.hzyjy.xunzhi.interview.knowledge.dao.mapper.*;
import com.hewei.hzyjy.xunzhi.interview.knowledge.rag.*;
import com.hewei.hzyjy.xunzhi.interview.knowledge.service.*;
import com.hewei.hzyjy.xunzhi.user.service.UserRoleService;
import java.util.*;
import org.junit.jupiter.api.*;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.transaction.support.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.*;

class KnowledgeGovernanceTest {
    KnowledgeDocumentMapper docs;KnowledgeChunkMapper chunks;KnowledgeLibraryMapper libs;KnowledgeReviewEventMapper events;
    KnowledgeRagService rag;KnowledgeLibraries libraries;UserRoleService roles;KnowledgeDocumentService service;
    KnowledgeDocumentDO source;UserContext owner=new UserContext(11L,"owner"),reviewer=new UserContext(22L,"reviewer");
    @BeforeEach void setup() {
        docs=mock(KnowledgeDocumentMapper.class);chunks=mock(KnowledgeChunkMapper.class);libs=mock(KnowledgeLibraryMapper.class);
        events=mock(KnowledgeReviewEventMapper.class);rag=mock(KnowledgeRagService.class);libraries=mock(KnowledgeLibraries.class);roles=mock(UserRoleService.class);
        var tx=mock(TransactionTemplate.class);
        when(tx.execute(any())).thenAnswer(inv->((TransactionCallback<?>)inv.getArgument(0)).doInTransaction(new SimpleTransactionStatus()));
        doCallRealMethod().when(tx).executeWithoutResult(any());
        service=new KnowledgeDocumentService(docs,chunks,libs,events,libraries,new KnowledgeRagProperties(),new PdfKnowledgeSplitter(),new KnowledgeCleaner(),rag,roles,tx);
        source=new KnowledgeDocumentDO();source.setId(10L);source.setOwnerId(11L);source.setLibraryId(2L);source.setVisibility("PRIVATE");
        source.setReviewStatus("PENDING");source.setVersion(1);source.setDelFlag(0);source.setTitle("事务面试笔记");source.setFileName("notes.md");
        source.setCategory("八股");source.setPageCount(0);source.setSourceNote("本人原创且允许共享");
        when(docs.selectById(10L)).thenReturn(source);when(docs.lock(10L)).thenReturn(source);when(docs.selectList(any())).thenReturn(List.of());
        var chunk=new KnowledgeChunkDO();chunk.setId(30L);chunk.setDocumentId(10L);chunk.setHeading("事务");
        chunk.setContent("事务需要关注隔离级别、可见性和并发异常。".repeat(8));chunk.setDelFlag(0);
        when(chunks.selectList(any())).thenReturn(List.of(chunk));
        when(roles.roles(anyString())).thenReturn(new UserRoleService.Roles(false,false,List.of("USER")));
        when(rag.indexDocument(any(),anyList())).thenReturn(true);
    }
    @Test void cleaningPreservesCodeAndDropsExactRepeats() {
        var clean=new KnowledgeCleaner();
        var result=clean.clean(List.of(new PdfKnowledgeSplitter.Chunk("A","\uFEFF SELECT  * FROM t;\r\n\r\n\r\n return x;\u200B"),
                new PdfKnowledgeSplitter.Chunk("A"," SELECT * FROM t;\n return x;")));
        assertEquals(1,result.chunks().size());assertEquals(1,result.removed());
        assertTrue(result.chunks().get(0).content().contains("SELECT * FROM t;"));
        assertEquals(result.hash(),clean.clean(result.chunks()).hash());
    }
    @Test void privatePreviewIsDeniedToOtherUserEvenWhenAdmin() {
        source.setReviewStatus("NONE");when(roles.roles("admin")).thenReturn(new UserRoleService.Roles(true,true,List.of("ADMIN")));
        assertThrows(ClientException.class,()->service.readable(10L,new UserContext(33L,"admin")));
        assertThrows(ClientException.class,()->service.readable(10L,new UserContext(44L,"stranger")));
    }
    @Test void onlyPendingSubmissionCanBeReadByReviewer() {
        when(roles.roles("reviewer")).thenReturn(new UserRoleService.Roles(false,true,List.of("REVIEWER")));
        assertSame(source,service.readable(10L,reviewer));source.setReviewStatus("REJECTED");
        assertThrows(ClientException.class,()->service.readable(10L,reviewer));
    }
    @Test void selfApprovalAndStaleVersionHaveNoWrites() {
        assertThrows(ClientException.class,()->service.review(10L,new KnowledgeDocumentService.ReviewRequest(true,"",1),owner));
        assertThrows(ClientException.class,()->service.review(10L,new KnowledgeDocumentService.ReviewRequest(true,"",0),reviewer));
        verify(docs,never()).insert(any(KnowledgeDocumentDO.class));verify(rag,never()).indexDocument(any(),any());
    }
    @Test void approvalCreatesIndependentPublicCopyAndAudit() {
        when(docs.insert(any(KnowledgeDocumentDO.class))).thenAnswer(inv->{KnowledgeDocumentDO d=inv.getArgument(0);d.setId(90L);when(docs.selectById(90L)).thenReturn(d);return 1;});
        var result=service.review(10L,new KnowledgeDocumentService.ReviewRequest(true,"来源及正文符合要求",1),reviewer);
        assertEquals("PUBLIC",result.getVisibility());assertNull(result.getOwnerId());assertEquals(1L,result.getLibraryId());
        assertEquals(10L,result.getSourceDocumentId());assertEquals("PRIVATE",source.getVisibility());assertEquals("APPROVED",source.getReviewStatus());
        assertEquals(90L,source.getPublicDocumentId());verify(events).insert(argThat((KnowledgeReviewEventDO e)->"APPROVE".equals(e.getAction())&&e.getActorId()==22L));
        verify(rag).indexDocument(eq(result),anyList());
    }
    @Test void duplicatePublicContentCannotBePublished() {
        when(docs.selectCount(any())).thenReturn(1L);
        assertThrows(ClientException.class,()->service.review(10L,new KnowledgeDocumentService.ReviewRequest(true,"",1),reviewer));
        assertEquals("PENDING",source.getReviewStatus());verify(docs,never()).insert(any(KnowledgeDocumentDO.class));
    }
    @Test void rejectionRequiresReasonAndCanBeResubmittedByOwner() {
        assertThrows(ClientException.class,()->service.review(10L,new KnowledgeDocumentService.ReviewRequest(false,"",1),reviewer));
        service.review(10L,new KnowledgeDocumentService.ReviewRequest(false,"缺少原作者许可",1),reviewer);
        assertEquals("REJECTED",source.getReviewStatus());assertEquals("缺少原作者许可",source.getReviewNote());
        assertThrows(ClientException.class,()->service.submit(10L,false,owner));
        service.submit(10L,true,owner);assertEquals("PENDING",source.getReviewStatus());assertEquals(3,source.getVersion());
    }
    @Test void repeatedUploadReturnsExistingAndDoesNotCallEmbedding() {
        when(libraries.defaultLibrary(11L)).thenReturn(2L);
        source.setChunkCount(1);source.setIndexStatus("READY");source.setCleaningSummary("已清洗");
        when(docs.selectOne(any(Wrapper.class))).thenReturn(source);
        var file=new MockMultipartFile("file","notes.md","text/markdown","事务隔离级别与索引。".repeat(10).getBytes(java.nio.charset.StandardCharsets.UTF_8));
        var result=service.upload(file,"","八股","","本人原创",null,owner);
        assertTrue(result.duplicate());assertEquals(10L,result.documentId());verify(rag,never()).indexDocument(any(),any());
    }
    @Test void blankCorruptAndUnsupportedFilesNeverWrite() {
        assertThrows(ClientException.class,()->service.upload(new MockMultipartFile("file","a.pdf","application/pdf",new byte[0]),"","","","",null,owner));
        assertThrows(ClientException.class,()->service.upload(new MockMultipartFile("file","a.pdf","application/pdf","broken".getBytes()),"","","","",null,owner));
        assertThrows(ClientException.class,()->service.upload(new MockMultipartFile("file","a.zip","application/zip","data".getBytes()),"","","","",null,owner));
        verify(docs,never()).insert(any(KnowledgeDocumentDO.class));
    }
    @Test void pendingDocumentsCannotBeEditedOrDeletedUntilWithdrawn() {
        assertThrows(ClientException.class,()->service.updateMetadata(10L,new KnowledgeDocumentService.MetadataInput("新标题","八股","原创"),owner));
        assertThrows(ClientException.class,()->service.delete(10L,owner));
        service.cancel(10L,owner);assertEquals("NONE",source.getReviewStatus());
    }
}

package com.hewei.hzyjy.xunzhi.interview.knowledge;
import com.hewei.hzyjy.xunzhi.interview.knowledge.dao.entity.*;
import com.hewei.hzyjy.xunzhi.interview.knowledge.dao.mapper.*;
import com.hewei.hzyjy.xunzhi.interview.knowledge.service.KnowledgeLibraries;
import com.hewei.hzyjy.xunzhi.common.convention.exception.ClientException;
import org.junit.jupiter.api.Test;
import static org.mockito.Mockito.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
class KnowledgeLibraryAccessTest {
    @Test void systemLibraryIsReadableButNotWritableAndOtherPrivateLibraryIsDenied() {
        var mapper=mock(KnowledgeLibraryMapper.class);var docs=mock(KnowledgeDocumentMapper.class);
        var service=new KnowledgeLibraries(mapper,docs);
        var shared=new KnowledgeLibraryDO();shared.setId(1L);shared.setDelFlag(0);
        var own=new KnowledgeLibraryDO();own.setId(2L);own.setOwnerId(7L);own.setDelFlag(0);
        when(mapper.selectById(1L)).thenReturn(shared);when(mapper.selectById(2L)).thenReturn(own);
        assertSame(shared,service.readable(1L,8L));assertThrows(ClientException.class,()->service.writable(1L,8L));
        assertThrows(ClientException.class,()->service.readable(2L,8L));assertSame(own,service.writable(2L,7L));
        when(docs.selectCount(any())).thenReturn(1L);assertThrows(ClientException.class,()->service.delete(2L,7L));
        verify(mapper,never()).update(any(),any());
    }
}

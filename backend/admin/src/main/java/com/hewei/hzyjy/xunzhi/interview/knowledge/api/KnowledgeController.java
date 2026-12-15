package com.hewei.hzyjy.xunzhi.interview.knowledge.api;
import com.hewei.hzyjy.xunzhi.common.convention.annotation.CurrentUser;
import com.hewei.hzyjy.xunzhi.common.convention.context.UserContext;
import com.hewei.hzyjy.xunzhi.common.convention.result.*;
import com.hewei.hzyjy.xunzhi.interview.knowledge.dao.entity.*;
import com.hewei.hzyjy.xunzhi.interview.knowledge.service.*;
import com.hewei.hzyjy.xunzhi.interview.knowledge.rag.KnowledgeRagService.KnowledgeHit;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

@RestController
@RequestMapping("/api/xunzhi/v1/interview/knowledge")
@RequiredArgsConstructor
public class KnowledgeController {
    private final KnowledgeDocumentService documents;
    private final KnowledgeLibraries libraries;
    public record Submission(boolean consent) {}
    @GetMapping("/libraries")
    public Result<List<KnowledgeLibraryDO>> libraries(@CurrentUser UserContext user) {return Results.success(libraries.list(user.getUserId()));}
    @PostMapping("/libraries")
    public Result<KnowledgeLibraryDO> create(@RequestBody KnowledgeLibraries.LibraryInput input,@CurrentUser UserContext user) {return Results.success(libraries.save(null,input,user.getUserId()));}
    @PutMapping("/libraries/{id}")
    public Result<KnowledgeLibraryDO> update(@PathVariable Long id,@RequestBody KnowledgeLibraries.LibraryInput input,@CurrentUser UserContext user) {return Results.success(libraries.save(id,input,user.getUserId()));}
    @PostMapping("/libraries/{id}/delete")
    public Result<Void> deleteLibrary(@PathVariable Long id,@CurrentUser UserContext user) {libraries.delete(id,user.getUserId());return Results.success();}
    @PostMapping("/documents")
    public Result<KnowledgeDocumentService.UploadResult> upload(@RequestParam("file") MultipartFile file,
            @RequestParam(required=false) String title,@RequestParam(required=false) String category,
            @RequestParam(required=false) String password,@RequestParam(required=false) String sourceNote,
            @RequestParam(required=false) Long libraryId,@CurrentUser UserContext user) {
        return Results.success(documents.upload(file,title,category,password,sourceNote,libraryId,user));
    }
    @GetMapping("/documents")
    public Result<List<KnowledgeDocumentDO>> list(@RequestParam(required=false) Long libraryId,@CurrentUser UserContext user) {return Results.success(documents.list(libraryId,user));}
    @PostMapping("/documents/{id}/delete")
    public Result<Void> delete(@PathVariable Long id,@CurrentUser UserContext user) {documents.delete(id,user);return Results.success();}
    @PutMapping("/documents/{id}")
    public Result<KnowledgeDocumentDO> metadata(@PathVariable Long id,@RequestBody KnowledgeDocumentService.MetadataInput input,@CurrentUser UserContext user) {return Results.success(documents.updateMetadata(id,input,user));}
    @GetMapping("/search")
    public Result<List<KnowledgeHit>> search(@RequestParam String query,@RequestParam(required=false) Integer topK,
            @RequestParam(required=false) Long libraryId,@CurrentUser UserContext user) {return Results.success(documents.search(query,topK,libraryId,user));}
    @PostMapping("/rebuild-index")
    public Result<Integer> rebuild(@RequestParam(required=false) Long libraryId,@CurrentUser UserContext user) {return Results.success(documents.rebuild(libraryId,user));}
    @GetMapping("/documents/{id}/content")
    public Result<KnowledgeDocumentService.ContentPage> content(@PathVariable Long id,@RequestParam(defaultValue="1") int page,
            @RequestParam(defaultValue="20") int size,@CurrentUser UserContext user) {return Results.success(documents.content(id,page,size,user));}
    @GetMapping("/documents/{id}/chunks")
    public Result<String> preview(@PathVariable Long id,@RequestParam(defaultValue="5") int limit,@CurrentUser UserContext user) {
        return Results.success(documents.content(id,1,Math.min(20,limit),user).items().stream().map(c->c.getContent()).collect(java.util.stream.Collectors.joining("\n\n")));
    }
    @PostMapping("/documents/{id}/submit")
    public Result<KnowledgeDocumentDO> submit(@PathVariable Long id,@RequestBody Submission request,@CurrentUser UserContext user) {return Results.success(documents.submit(id,request.consent(),user));}
    @PostMapping("/documents/{id}/cancel")
    public Result<Void> cancel(@PathVariable Long id,@CurrentUser UserContext user) {documents.cancel(id,user);return Results.success();}
    @GetMapping("/review-queue")
    public Result<List<KnowledgeDocumentDO>> queue(@CurrentUser UserContext user) {return Results.success(documents.pending(user));}
    @PostMapping("/documents/{id}/review")
    public Result<KnowledgeDocumentDO> review(@PathVariable Long id,@RequestBody KnowledgeDocumentService.ReviewRequest request,@CurrentUser UserContext user) {return Results.success(documents.review(id,request,user));}
    @GetMapping("/documents/{id}/review-history")
    public Result<List<KnowledgeReviewEventDO>> history(@PathVariable Long id,@CurrentUser UserContext user) {return Results.success(documents.history(id,user));}
}

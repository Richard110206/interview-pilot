package com.hewei.hzyjy.xunzhi.interview.learning;

import com.hewei.hzyjy.xunzhi.common.convention.annotation.CurrentUser;
import com.hewei.hzyjy.xunzhi.common.convention.result.*;
import com.hewei.hzyjy.xunzhi.common.convention.exception.ClientException;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import org.bson.Document;

@RestController @RequiredArgsConstructor
@RequestMapping("/api/xunzhi/v1/interview/learning/items/{id}/coach")
public class InterviewReviewController {
    private final InterviewReviewCoach coach;
    public record Message(String message,String requestId) { }
    public record Repository(String message) { }
    @GetMapping public Result<Document> read(@PathVariable String id,@CurrentUser Long user){return Results.success(coach.read(id,user));}
    @PostMapping public Result<Document> message(@PathVariable String id,@RequestBody Message request,@CurrentUser Long user)throws Exception{return Results.success(coach.coach(id,user,request.message(),request.requestId()));}
    @GetMapping("/project") public Result<?> project(@PathVariable String id,@CurrentUser Long user){return Results.success(coach.project(id,user));}
    @PostMapping("/project") public Result<?> repository(@PathVariable String id,@RequestBody Repository request,@CurrentUser Long user)throws Exception{return Results.success(coach.attach(id,user,request.message(),null,null));}
    @PostMapping(value="/project/zip",consumes="multipart/form-data")
    public Result<?> zip(@PathVariable String id,@RequestParam("file") MultipartFile file,@CurrentUser Long user)throws Exception{
        if(file.getSize()>10*1024*1024 || file.getOriginalFilename()==null || !file.getOriginalFilename().toLowerCase().endsWith(".zip"))throw new ClientException("请上传10MB以内的源码ZIP");
        return Results.success(coach.attach(id,user,null,file.getBytes(),file.getOriginalFilename()));
    }
}

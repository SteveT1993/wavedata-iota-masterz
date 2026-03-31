import 'dart:convert';

import 'package:flutter/cupertino.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:jiffy/jiffy.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:wavedata/constants.dart';
import 'package:http/http.dart' as http;

import '../model/study_action.dart';

const domain = 'https://wavedata-iota-api.vercel.app';

final mainProvider =
    ChangeNotifierProvider<MainProvider>((ref) => MainProvider());

class MainProvider extends ChangeNotifier {
  String _ProfileImage = "https://i.postimg.cc/SsxGw5cZ/person.jpg";
  String get ProfileImage => _ProfileImage;
  void updateImage(String img) {
    _ProfileImage = img;
    notifyListeners();
  }

  var supportStatus = {"level1": false, "level2": false};

  void updateSurveyStatus(var data) {
    supportStatus = data;
    notifyListeners();
  }

  var userDetails = {
    "userid": -1,
    "credits": 0,
    "ongoingcredit": null,
    "totalongoingcredit": null,
    "walletAddress": "",
  };

  void updateUserDetails(userdata) {
    userDetails = userdata;
    notifyListeners();
  }

  Future<void> GetUserData() async {
       final prefs = await SharedPreferences.getInstance();
     var useridStr = prefs.getString("userid");
     if (useridStr == null || useridStr == notFoundKey) return;
     int userid = int.parse(useridStr.toString());

    var url = Uri.parse('${domain}/api/GET/getUserDetails?userid=${userid}');
    var correctStatus = false;
    var response = null;
    while (correctStatus == false) {
      final response_draft = await http.get(url);
      if (response_draft.statusCode == 200) {
        correctStatus = true;
        response = response_draft;
      } else {
        await Future.delayed(Duration(seconds: 2));
      }
    }
    var responseData = json.decode(response.body);

    var dataUD = (responseData['value']);

    // Safely parse credits which may be null or non-numeric
    double credits = 0;
    try {
      if (dataUD['credits'] != null) {
        final creditsStr = dataUD['credits'].toString();
        final parsedInt = int.tryParse(creditsStr);
        if (parsedInt != null) {
          credits = parsedInt / 1e9;
        } else {
          final parsedDouble = double.tryParse(creditsStr);
          if (parsedDouble != null) credits = parsedDouble;
        }
      }
    } catch (e) {
      credits = 0;
    }
    userDetails["credits"] = credits;
    userDetails["walletAddress"] = dataUD['walletAddress'] ?? "";

    updateUserDetails(userDetails);

    var imageData = dataUD['image'];
    if (imageData != null && imageData.toString().isNotEmpty) {
      updateImage(imageData.toString());
    }
  }

  var ongoingStudies = {
    "studyid": -1,
    "title": "",
    "description": "",
    "image": "",
    "startSurvey": 0,
    "totalprice": 0
  };
  bool isOngoingStudy = false;

  void updateOngoignStudies(data) {
    ongoingStudies = data;
    notifyListeners();
  }

  var onGoingInformedConsent = StudyAction(
      id: "informed_consent",
      when: "Today",
      content: "Informed Consent",
      isDone: false);
  void updateOngoignInformed(data) {
    onGoingInformedConsent = data;
    notifyListeners();
  }

var surveyActions =[];
 void updateSurveysActions(data) {
    surveyActions = data;
    notifyListeners();
  }
  Future<void> GetOngoingData() async {
    ongoingStudies = {
      "studyid": -1,
      "title": "",
      "description": "",
      "image": "",
      "startSurvey": 0,
      "totalprice": 0
    };
    final prefs = await SharedPreferences.getInstance();
    var useridStr = prefs.getString("userid");
    if (useridStr == null || useridStr == notFoundKey) return;
    int userid = int.parse(useridStr.toString());

    var url =
        Uri.parse('${domain}/api/GET/Study/GetOngoingStudy?userid=${userid}');
    var correctStatus = false;
    var response = null;
    while (correctStatus == false) {
      final response_draft = await http.get(url);
      if (response_draft.statusCode == 200) {
        correctStatus = true;
        response = response_draft;
      } else {
        await Future.delayed(Duration(seconds: 2));
      }
    }
    var responseData = json.decode(response.body);

    var data = (responseData['value']);

    // Some API responses may return non-JSON sentinel values like 'None' or null.
    if (data == null) return;
    final dataStr = data.toString();

    if (dataStr == notFoundKey || dataStr.toLowerCase() == 'none' || dataStr.trim().isEmpty) {
      return;
    }

    isOngoingStudy = true;

    dynamic decoded_data;
    try {
      decoded_data = json.decode(dataStr);
    } catch (e) {
      // If decoding fails, abort handling ongoing data.
      return;
    }

      try {
        //Studies
        var element = decoded_data['Study'];
        ongoingStudies['studyid'] = element['id'];
        ongoingStudies['title'] = element['title'];
        ongoingStudies['image'] = element['image'];
        ongoingStudies['description'] = element['description'];
        ongoingStudies['totalprice'] = element['budget'];
        userDetails['totalongoingcredit'] =
            element['budget'] != null ? element['budget'] : 0;
      } catch (e) {}
      updateOngoignStudies(ongoingStudies);

      //Surveys
      var SurveyAllElement = decoded_data['Survey'];
      var SurveyAllCompletedElement = decoded_data['Completed'];
      double totalcredit = 0;
      bool first_today = false;
      var dummyActions = [];
      for (var i = 0; i < SurveyAllElement.length; i++) {
       var SurveyElement = SurveyAllElement[i];
          var completedSurvey = SurveyAllCompletedElement.where(
              (e) => e['survey_id'] == SurveyElement['id']);
          String timeToday = "Today";
          if (completedSurvey.length > 0) {
            var completedData = completedSurvey.toList()[0];
            String completedDate = completedData['date'];
            String timeToday =
                Jiffy(DateTime.parse(completedDate)).fromNow(); // a year ago
            totalcredit += double.parse(SurveyElement['reward'].toString());
          }
          bool status = completedSurvey.length > 0;
          if (!status) {
            timeToday = "Tomorrow";
            if (!first_today) {
              timeToday = "Today";
              first_today = true;
            }
          }
          dummyActions.add(
            StudyAction(
                id: SurveyElement['id'].toString(),
                when: timeToday,
                content: SurveyElement['name'],
                isDone: status),
          );
      }
      updateSurveysActions(dummyActions);
      
      userDetails['ongoingcredit'] = totalcredit;

      updateUserDetails(userDetails);

      //Informed Consent
      var InformedCompleted = decoded_data['CompletedInformed'];

      if (InformedCompleted != notFoundKey) {
        //Informed Consent
        String timeToday =
            Jiffy(DateTime.parse(InformedCompleted['date'])).fromNow();
        var data = StudyAction(
            id: "informed_consent",
            when: timeToday,
            content: "Informed Consent",
            isDone: true);
        updateOngoignInformed(data);
      }

      //Badges
      var supportStatus = {"level1": false, "level2": false};
      if (decoded_data['CompletedInformed'] != notFoundKey) {
        supportStatus['level1'] = true;
      }

      //Surveys
      for (var i = 0; i < SurveyAllElement.length; i++) {
        var SurveyElement = SurveyAllElement[i];
        var completedSurvey = SurveyAllCompletedElement.where(
            (e) => e['survey_id'] == SurveyElement['id']);
        if (completedSurvey.length > 0) {
          supportStatus['level2'] = true;
        }
      }

      updateSurveyStatus(supportStatus);
    }
}
